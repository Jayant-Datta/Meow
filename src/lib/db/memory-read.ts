import { Clock, systemClock } from "../temporal/clock";
import {
  DEFAULT_TIMEZONE,
  formatAnnotatedTimestamp,
  getUtcRangeForLocalDate,
  getYmdHmInTimeZone,
  resolveTimeZone,
  stripThoughts,
} from "../temporal/calendar";
import { getSnapshotsByMessageIds } from "./snapshot-store";
import {
  CrossChatMemoryMatch,
  DEFAULT_USER_ID,
  getDb,
  MessageRecord,
  MessageStatus,
  StoredToolInvocation,
  UserFactRecord,
} from "./sqlite";
import { deriveChatTitle } from "./memory-write";

export const MAX_MEMORY_WINDOW_DAYS = 45;
export const MAX_CATALOG_ITEMS = 35;

interface RawUserRow {
  rowid: number;
  id: string;
  sessionId: string;
  sessionTitle: string;
  content: string;
  createdAt: string;
  status?: MessageStatus | null;
}

interface RawAssistantReplyRow {
  id: string;
  content: string;
  createdAt: string;
}

const FAILED_RECALL_REPLY_RE =
  /^(?:i\s+don[’']t\s+(?:have\s+(?:a|any)\s+record|see\s+(?:a|any)\s+earlier|recall|remember)|there\s+(?:is|are)\s+no\s+(?:record|mention))/i;

function isUninformativeRecallFailure(content?: string): boolean {
  if (!content) return false;
  return FAILED_RECALL_REPLY_RE.test(content.trim());
}

/**
 * Computes the strict ISO-8601 UTC window cutoff using the injected `now` timestamp so
 * SQLite uses `m.createdAt >= ?` against `idx_messages_created` without wrapping the column.
 */
export function getMemoryWindowCutoffIso(
  now: Date = systemClock.now(),
  days: number = MAX_MEMORY_WINDOW_DAYS
): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

/**
 * Tier-0 Read: Retrieves persistent user identity & preference facts (`O(1)` lookup).
 */
export function getAllUserFacts(
  limit: number = 15,
  userId: string = DEFAULT_USER_ID
): UserFactRecord[] {
  const db = getDb();
  try {
    const rows = db
      .prepare(
        `SELECT factKey, factValue, userId, sourceSessionId, updatedAt
         FROM user_facts
         WHERE userId = ?
         ORDER BY updatedAt DESC
         LIMIT ?`
      )
      .all(userId, limit) as UserFactRecord[];
    return rows || [];
  } catch {
    return [];
  }
}

/**
 * Fetches chronological message history for a session.
 */
export function getMessagesBySession(sessionId: string, userId?: string): MessageRecord[] {
  const db = getDb();
  const rows = (userId
    ? db
        .prepare(
          `SELECT id, sessionId, userId, role, content, createdAt, toolInvocations, latencyMs, status, parentUserMessageId
           FROM messages
           WHERE sessionId = ? AND userId = ?
           ORDER BY createdAt ASC, rowid ASC`
        )
        .all(sessionId, userId)
    : db
        .prepare(
          `SELECT id, sessionId, userId, role, content, createdAt, toolInvocations, latencyMs, status, parentUserMessageId
           FROM messages
           WHERE sessionId = ?
           ORDER BY createdAt ASC, rowid ASC`
        )
        .all(sessionId)) as Array<{
    id: string;
    sessionId: string;
    userId?: string;
    role: string;
    content: string;
    createdAt: string;
    toolInvocations?: string | null;
    latencyMs?: number | null;
    status?: MessageStatus | null;
    parentUserMessageId?: string | null;
  }>;

  return (rows || []).map((row) => {
    let parsedTools: StoredToolInvocation[] | undefined;
    if (row.toolInvocations) {
      try {
        parsedTools = JSON.parse(row.toolInvocations) as StoredToolInvocation[];
      } catch {
        parsedTools = undefined;
      }
    }
    return {
      id: row.id,
      sessionId: row.sessionId,
      userId: row.userId ?? DEFAULT_USER_ID,
      role: row.role as MessageRecord["role"],
      content: row.content,
      createdAt: row.createdAt,
      status: row.status ?? "complete",
      parentUserMessageId: row.parentUserMessageId ?? null,
      ...(parsedTools && parsedTools.length > 0 ? { toolInvocations: parsedTools } : {}),
      ...(typeof row.latencyMs === "number" ? { latencyMs: row.latencyMs } : {}),
    };
  });
}

/**
 * Retrieves all non-empty sessions sorted by most recent message activity.
 */
export function getAllSessions(userId: string = DEFAULT_USER_ID): Array<{
  id: string;
  title: string;
  createdAt: string;
  lastActivityAt: string;
  messageCount: number;
  lastMessage?: string;
}> {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT 
        s.id,
        s.title,
        s.createdAt,
        COALESCE(MAX(m.createdAt), s.createdAt) as lastActivityAt,
        COUNT(m.id) as messageCount,
        (SELECT content FROM messages WHERE sessionId = s.id AND role = 'user' ORDER BY createdAt ASC, rowid ASC LIMIT 1) as firstUserMessage,
        (SELECT content FROM messages WHERE sessionId = s.id ORDER BY createdAt DESC, rowid DESC LIMIT 1) as lastMessage
      FROM sessions s
      LEFT JOIN messages m ON m.sessionId = s.id
      WHERE s.userId = ?
      GROUP BY s.id
      HAVING COUNT(m.id) > 0
      ORDER BY lastActivityAt DESC
    `)
    .all(userId) as Array<{
    id: string;
    title?: string | null;
    createdAt: string;
    lastActivityAt: string;
    messageCount: number;
    firstUserMessage?: string | null;
    lastMessage?: string | null;
  }>;

  return (rows || []).map((r) => {
    const computedTitle =
      r.title?.trim() ||
      (r.id.startsWith("demo-")
        ? "Demo: Nov 3 / Postgres / 5 CRMs"
        : deriveChatTitle(r.firstUserMessage || r.lastMessage || "New Chat"));

    return {
      id: r.id,
      title: computedTitle,
      createdAt: r.createdAt,
      lastActivityAt: r.lastActivityAt,
      messageCount: r.messageCount,
      lastMessage: r.lastMessage ?? undefined,
    };
  });
}

/**
 * Resolves each user turn's paired assistant reply safely:
 * 1. Exact foreign-link (`parentUserMessageId = u.id`) when recorded.
 * 2. Safe legacy fallback: next assistant message in `u.sessionId` ONLY IF `u.status` is not
 *    `cancelled`/`error` AND no subsequent `user` turn intervened before that assistant message
 *    (preventing stopped/failed turns from falsely pairing with a later turn's answer).
 */
function findPairedReply(u: RawUserRow): RawAssistantReplyRow | undefined {
  const db = getDb();

  const direct = db
    .prepare(
      `SELECT id, content, createdAt
       FROM messages
       WHERE parentUserMessageId = ?
         AND role = 'assistant'
       ORDER BY rowid DESC
       LIMIT 1`
    )
    .get(u.id) as RawAssistantReplyRow | undefined;

  if (direct) return direct;

  if (u.status === "cancelled" || u.status === "error") {
    return undefined;
  }

  const fallback = db
    .prepare(
      `SELECT a.id, a.content, a.createdAt
       FROM messages a
       WHERE a.sessionId = ?
         AND a.role = 'assistant'
         AND a.parentUserMessageId IS NULL
         AND (a.createdAt > ? OR (a.createdAt = ? AND a.rowid > ?))
         AND NOT EXISTS (
           SELECT 1 FROM messages u2
           WHERE u2.sessionId = ?
             AND u2.role = 'user'
             AND (u2.createdAt > ? OR (u2.createdAt = ? AND u2.rowid > ?))
             AND (u2.createdAt < a.createdAt OR (u2.createdAt = a.createdAt AND u2.rowid < a.rowid))
         )
       ORDER BY a.createdAt ASC, a.rowid ASC
       LIMIT 1`
    )
    .get(
      u.sessionId,
      u.createdAt,
      u.createdAt,
      u.rowid,
      u.sessionId,
      u.createdAt,
      u.createdAt,
      u.rowid
    ) as RawAssistantReplyRow | undefined;

  return fallback;
}

function hydrateMatchedUserPairs(
  rows: RawUserRow[],
  matchType: "date" | "fts" | "recent" = "date"
): Array<CrossChatMemoryMatch & { rowid: number }> {
  if (rows.length === 0) return [];

  const preliminary: Array<{
    rowid: number;
    u: RawUserRow;
    reply?: RawAssistantReplyRow;
  }> = [];
  const seenNormalizedPrompts = new Set<string>();

  for (const u of rows) {
    const reply = findPairedReply(u);
    if (isUninformativeRecallFailure(reply?.content)) {
      continue;
    }

    const normPrompt = u.content.toLowerCase().replace(/\s+/g, " ").trim();
    if (!normPrompt || seenNormalizedPrompts.has(normPrompt)) {
      continue;
    }
    seenNormalizedPrompts.add(normPrompt);
    preliminary.push({ rowid: u.rowid, u, reply });
  }

  const replyIds = preliminary
    .map((p) => p.reply?.id)
    .filter((id): id is string => Boolean(id));
  const snapshotsByMsgId = getSnapshotsByMessageIds(replyIds);

  return preliminary.map(({ rowid, u, reply }) => ({
    rowid,
    sessionId: u.sessionId,
    sessionTitle: u.sessionTitle,
    userMessageId: u.id,
    userContent: u.content,
    userCreatedAt: u.createdAt,
    userStatus: u.status ?? "complete",
    assistantMessageId: reply?.id,
    assistantContent: reply?.content,
    assistantCreatedAt: reply?.createdAt,
    snapshot: reply?.id ? snapshotsByMsgId.get(reply.id) : undefined,
    matchType,
  }));
}

/**
 * Fast-path local-calendar-date Push lookup (`idx_messages_created` range scan per local day).
 * Converts each user-local YYYY-MM-DD date in `timeZone` into exact UTC bounds before querying SQLite.
 */
export function findCrossChatMemoriesByDates(
  excludeSessionId: string,
  targetDatesYmd: string[],
  limit: number = 4,
  timeZone: string = DEFAULT_TIMEZONE,
  userId: string = DEFAULT_USER_ID
): CrossChatMemoryMatch[] {
  if (targetDatesYmd.length === 0) return [];
  const db = getDb();
  const resolvedTz = resolveTimeZone(timeZone).timeZone;

  const validDates = targetDatesYmd.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  if (validDates.length === 0) return [];

  const rangeClauses = validDates.map(() => `(m.createdAt >= ? AND m.createdAt <= ?)`).join(" OR ");
  const rangeParams: string[] = [];
  for (const ymd of validDates) {
    const { startIso, endIso } = getUtcRangeForLocalDate(ymd, resolvedTz);
    rangeParams.push(startIso, endIso);
  }

  const rows = db
    .prepare(
      `SELECT m.rowid as rowid, m.id, m.sessionId, COALESCE(s.title, 'Past Chat') as sessionTitle,
              m.content, m.createdAt, COALESCE(m.status, 'complete') as status
       FROM messages m
       JOIN sessions s ON s.id = m.sessionId
       WHERE m.sessionId != ?
         AND m.userId = ?
         AND m.role = 'user'
         AND COALESCE(m.status, 'complete') NOT IN ('cancelled', 'error')
         AND (${rangeClauses})
       ORDER BY m.createdAt DESC, m.rowid DESC
       LIMIT ?`
    )
    .all(excludeSessionId, userId, ...rangeParams, Math.max(limit * 2, 8)) as RawUserRow[];

  return hydrateMatchedUserPairs(rows, "date").slice(0, limit);
}

/**
 * Builds the compact bounded recent-question catalog (~250–350 tokens total) and tracks
 * `totalInWindow` / `truncated` so the model never gives false-negative claims when >35 prompts exist.
 */
export function buildBoundedPromptCatalog(params: {
  excludeSessionId: string;
  clock?: Clock;
  timeZone?: string;
  userId?: string;
}): {
  catalogText: string;
  itemCount: number;
  totalInWindow: number;
  truncated: boolean;
} {
  const {
    excludeSessionId,
    clock = systemClock,
    timeZone = DEFAULT_TIMEZONE,
    userId = DEFAULT_USER_ID,
  } = params;

  const db = getDb();
  const resolvedTz = resolveTimeZone(timeZone).timeZone;
  const cutoffIso = getMemoryWindowCutoffIso(clock.now(), MAX_MEMORY_WINDOW_DAYS);

  const recentRows = db
    .prepare(
      `SELECT m.rowid as rowid, m.id, m.sessionId, '' as sessionTitle,
              m.content, m.createdAt, COALESCE(m.status, 'complete') as status
       FROM messages m
       WHERE m.sessionId != ?
         AND m.userId = ?
         AND m.role = 'user'
         AND m.createdAt >= ?
       ORDER BY m.createdAt DESC, m.rowid DESC
       LIMIT 250`
    )
    .all(excludeSessionId, userId, cutoffIso) as RawUserRow[];

  const seenNormalized = new Set<string>();
  const lines: string[] = [];
  let totalInWindow = 0;

  for (const row of recentRows) {
    const cleanQ = row.content.replace(/\s+/g, " ").trim();
    const norm = cleanQ.toLowerCase();
    if (!norm || seenNormalized.has(norm)) continue;

    const reply = findPairedReply(row);
    if (isUninformativeRecallFailure(reply?.content)) {
      continue;
    }

    seenNormalized.add(norm);
    totalInWindow += 1;

    if (lines.length < MAX_CATALOG_ITEMS) {
      const shortQ = cleanQ.length > 85 ? `${cleanQ.slice(0, 82)}...` : cleanQ;
      const localDateTime = getYmdHmInTimeZone(row.createdAt, resolvedTz);
      const cancelledTag =
        row.status === "cancelled" || row.status === "error" || !reply ? " [no completed reply]" : "";
      lines.push(`${row.rowid}|${localDateTime}|${shortQ}${cancelledTag}`);
    }
  }

  return {
    catalogText:
      lines.length > 0
        ? `rowId|localDateTime(${resolvedTz})|question\n${lines.join("\n")}`
        : `No past chats found within the last ${MAX_MEMORY_WINDOW_DAYS} days.`,
    itemCount: lines.length,
    totalInWindow,
    truncated: totalInWindow > lines.length,
  };
}

function buildSafeFtsQuery(rawQuery: string): string | null {
  const tokens = rawQuery
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const unique = Array.from(new Set(tokens)).slice(0, 6);
  if (unique.length === 0) return null;
  return unique.map((tok) => `${tok}*`).join(" OR ");
}

/**
 * Full-text deep recall across ALL saved dates via `messages_fts` (`porter unicode61`).
 * Used on demand when the 35-item catalog is truncated or misses older topics.
 */
export function searchMemoryByKeywords(params: {
  excludeSessionId: string;
  query: string;
  limit?: number;
  userId?: string;
}): Array<CrossChatMemoryMatch & { rowid: number }> {
  const { excludeSessionId, query, limit = 5, userId = DEFAULT_USER_ID } = params;
  const ftsQuery = buildSafeFtsQuery(query);
  if (!ftsQuery) return [];

  const db = getDb();
  try {
    const matchedMsgs = db
      .prepare(
        `SELECT m.rowid as rowid, m.id, m.sessionId, COALESCE(s.title, 'Past Chat') as sessionTitle,
                m.role, m.content, m.createdAt, COALESCE(m.status, 'complete') as status,
                m.parentUserMessageId
         FROM messages_fts f
         JOIN messages m ON m.rowid = f.rowid
         JOIN sessions s ON s.id = m.sessionId
         WHERE messages_fts MATCH ?
           AND m.sessionId != ?
           AND m.userId = ?
         ORDER BY bm25(messages_fts), m.createdAt DESC
         LIMIT 15`
      )
      .all(ftsQuery, excludeSessionId, userId) as Array<
      RawUserRow & { role: string; parentUserMessageId?: string | null }
    >;

    const resolvedUserRows: RawUserRow[] = [];
    const seenUserIds = new Set<string>();

    const userByIdStmt = db.prepare(
      `SELECT m.rowid as rowid, m.id, m.sessionId, COALESCE(s.title, 'Past Chat') as sessionTitle,
              m.content, m.createdAt, COALESCE(m.status, 'complete') as status
       FROM messages m
       JOIN sessions s ON s.id = m.sessionId
       WHERE m.id = ?`
    );

    const precedingUserStmt = db.prepare(
      `SELECT m.rowid as rowid, m.id, m.sessionId, COALESCE(s.title, 'Past Chat') as sessionTitle,
              m.content, m.createdAt, COALESCE(m.status, 'complete') as status
       FROM messages m
       JOIN sessions s ON s.id = m.sessionId
       WHERE m.sessionId = ?
         AND m.role = 'user'
         AND (m.createdAt < ? OR (m.createdAt = ? AND m.rowid < ?))
       ORDER BY m.createdAt DESC, m.rowid DESC
       LIMIT 1`
    );

    for (const msg of matchedMsgs || []) {
      let userRow: RawUserRow | undefined;
      if (msg.role === "user") {
        userRow = msg;
      } else if (msg.role === "assistant") {
        if (msg.parentUserMessageId) {
          userRow = userByIdStmt.get(msg.parentUserMessageId) as RawUserRow | undefined;
        }
        if (!userRow) {
          userRow = precedingUserStmt.get(
            msg.sessionId,
            msg.createdAt,
            msg.createdAt,
            msg.rowid
          ) as RawUserRow | undefined;
        }
      }
      if (userRow && !seenUserIds.has(userRow.id)) {
        seenUserIds.add(userRow.id);
        resolvedUserRows.push(userRow);
      }
    }

    return hydrateMatchedUserPairs(resolvedUserRows, "fts").slice(0, limit);
  } catch {
    return [];
  }
}

function formatTurnsForModel(
  matched: Array<CrossChatMemoryMatch & { rowid?: number }>,
  timeZone: string
) {
  const maxReplyLen = matched.length === 1 ? 450 : 280;
  return matched.map((m) => {
    const cleanReply = m.assistantContent ? stripThoughts(m.assistantContent) : undefined;
    const isCancelledOrFailed =
      !cleanReply && (m.userStatus === "cancelled" || m.userStatus === "error" || !m.assistantContent);

    return {
      ...(typeof m.rowid === "number" ? { internalRef: m.rowid } : {}),
      sessionTitle: m.sessionTitle,
      askedAt: formatAnnotatedTimestamp(m.userCreatedAt, timeZone),
      userPrompt: m.userContent,
      turnStatus: m.assistantContent ? "complete" : m.userStatus ?? "incomplete",
      assistantReply: cleanReply
        ? cleanReply.length > maxReplyLen
          ? `${cleanReply.slice(0, maxReplyLen)}...`
          : cleanReply
        : isCancelledOrFailed
        ? "No completed answer was recorded for this turn (it was stopped or errored before finishing)."
        : "No assistant reply recorded for this turn.",
      ...(m.snapshot
        ? {
            snapshot: {
              asOf: m.snapshot.asOfLocalDate,
              asOfUtc: m.snapshot.asOfUtc,
              claims: m.snapshot.claims.slice(0, 8),
              sourceUrls: m.snapshot.sourceUrls,
            },
          }
        : {}),
    };
  });
}

/**
 * Fetches full Q + trimmed assistant reply (and snapshot) for requested `rowIds` or `dateYmd`.
 * If guessed/stale `rowIds` yield 0 turns AND `dateYmd` is provided, falls back automatically to `dateYmd`.
 */
export function readTurnsByIdsOrDate(params: {
  excludeSessionId: string;
  rowIds?: number[];
  dateYmd?: string;
  timeZone?: string;
  userId?: string;
}) {
  const {
    excludeSessionId,
    rowIds = [],
    dateYmd,
    timeZone = DEFAULT_TIMEZONE,
    userId = DEFAULT_USER_ID,
  } = params;
  const db = getDb();
  const cleanIds = rowIds.filter((id) => Number.isInteger(id) && id > 0).slice(0, 4);

  let matched: Array<CrossChatMemoryMatch & { rowid?: number }> = [];

  if (cleanIds.length > 0) {
    const placeholders = cleanIds.map(() => "?").join(", ");
    const rows = db
      .prepare(
        `SELECT m.rowid as rowid, m.id, m.sessionId, COALESCE(s.title, 'Past Chat') as sessionTitle,
                m.content, m.createdAt, COALESCE(m.status, 'complete') as status
         FROM messages m
         JOIN sessions s ON s.id = m.sessionId
         WHERE m.sessionId != ?
           AND m.userId = ?
           AND m.role = 'user'
           AND m.rowid IN (${placeholders})
         ORDER BY m.createdAt DESC`
      )
      .all(excludeSessionId, userId, ...cleanIds) as RawUserRow[];

    matched = hydrateMatchedUserPairs(rows, "recent");
  }

  // Fallback to exact calendar date if `rowIds` was absent or returned empty
  if (matched.length === 0 && dateYmd && /^\d{4}-\d{2}-\d{2}$/.test(dateYmd.trim())) {
    matched = findCrossChatMemoriesByDates(excludeSessionId, [dateYmd.trim()], 4, timeZone, userId);
  }

  return formatTurnsForModel(matched, timeZone);
}

/**
 * Bounded 2-Step (+ optional FTS5 search) AI Memory Tool Executor:
 * - `mode: "catalog"` returns `userFacts` + up to 35 compact user questions in the last 45 days + `truncated` & `totalInWindow`.
 * - `mode: "read"` returns Q + reply + answer snapshot for specific `rowIds` (falling back to `dateYmd` on miss).
 * - `mode: "search"` queries `messages_fts` (`porter unicode61`) across all dates when catalog misses or is truncated.
 */
export function executeMemorySearchTool(params: {
  currentSessionId: string;
  mode?: "catalog" | "read" | "search";
  rowIds?: number[];
  dateYmd?: string;
  query?: string;
  clock?: Clock;
  timeZone?: string;
  userId?: string;
}) {
  const {
    currentSessionId,
    mode = "catalog",
    rowIds,
    dateYmd,
    query,
    clock = systemClock,
    timeZone = DEFAULT_TIMEZONE,
    userId = DEFAULT_USER_ID,
  } = params;

  const resolvedTz = resolveTimeZone(timeZone).timeZone;
  const userFacts = getAllUserFacts(15, userId).map((f) => ({
    key: f.factKey,
    value: f.factValue,
  }));

  if (mode === "search" && query?.trim()) {
    const ftsMatches = searchMemoryByKeywords({
      excludeSessionId: currentSessionId,
      query,
      limit: 5,
      userId,
    });
    const turns = formatTurnsForModel(ftsMatches, resolvedTz);
    return {
      mode: "search" as const,
      query,
      ...(userFacts.length > 0 ? { userFacts } : {}),
      turnsCount: turns.length,
      turns,
    };
  }

  if (mode === "read" || (rowIds && rowIds.length > 0) || dateYmd) {
    const turns = readTurnsByIdsOrDate({
      excludeSessionId: currentSessionId,
      rowIds,
      dateYmd,
      timeZone: resolvedTz,
      userId,
    });
    return {
      mode: "read" as const,
      ...(userFacts.length > 0 ? { userFacts } : {}),
      turnsCount: turns.length,
      turns,
    };
  }

  const { catalogText, itemCount, totalInWindow, truncated } = buildBoundedPromptCatalog({
    excludeSessionId: currentSessionId,
    clock,
    timeZone: resolvedTz,
    userId,
  });

  return {
    mode: "catalog" as const,
    windowDays: MAX_MEMORY_WINDOW_DAYS,
    maxItems: MAX_CATALOG_ITEMS,
    ...(userFacts.length > 0 ? { userFacts } : {}),
    itemCount,
    totalInWindow,
    truncated,
    catalog: catalogText,
  };
}
