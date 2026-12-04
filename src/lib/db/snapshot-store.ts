import { v4 as uuidv4 } from "uuid";
import {
  AnswerSnapshotRecord,
  DEFAULT_USER_ID,
  getDb,
  SnapshotClaim,
  StoredToolInvocation,
} from "./sqlite";
import { getYmdInTimeZone, stripThoughts } from "../temporal/calendar";

const MAX_CLAIMS_PER_SNAPSHOT = 12;

interface CollectedSource {
  title: string;
  url: string;
  text: string;
}

function collectSources(
  answerText: string,
  toolInvocations?: StoredToolInvocation[]
): CollectedSource[] {
  const sources: CollectedSource[] = [];
  const seenUrls = new Set<string>();

  // 1. Collect webSearch result URLs & titles
  for (const inv of toolInvocations || []) {
    if (inv.toolName !== "webSearch") continue;
    const res = inv.result as {
      results?: Array<{ title?: string; url?: string; content?: string }>;
    } | null;
    for (const r of res?.results || []) {
      const url = typeof r?.url === "string" ? r.url.trim() : "";
      if (!url || seenUrls.has(url)) continue;
      seenUrls.add(url);
      sources.push({
        title: (r.title || "").trim(),
        url,
        text: (r.content || "").trim(),
      });
    }
  }

  // 2. Collect explicit Markdown links [title](url)
  const linkRe = /\[([^\]]{1,120})\]\((https?:\/\/[^\s)]+)\)/g;
  let linkMatch: RegExpExecArray | null;
  while ((linkMatch = linkRe.exec(answerText)) !== null) {
    const url = linkMatch[2].trim();
    if (!seenUrls.has(url)) {
      seenUrls.add(url);
      sources.push({
        title: linkMatch[1].trim(),
        url,
        text: "",
      });
    }
  }

  return sources;
}

function matchBestSourceUrl(entity: string, value: string, sources: CollectedSource[]): string | undefined {
  if (sources.length === 0) return undefined;

  // Prefer inline markdown URL inside the claim line itself
  const inline = value.match(/\((https?:\/\/[^\s)]+)\)/);
  if (inline?.[1]) return inline[1];

  const entityTokens = entity
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);

  for (const src of sources) {
    const haystack = `${src.title} ${src.url} ${src.text}`.toLowerCase();
    if (entityTokens.some((tok) => haystack.includes(tok))) {
      return src.url;
    }
  }

  return sources.length === 1 ? sources[0].url : undefined;
}

function normalizeClaimText(raw: string): string {
  return raw
    .replace(/\*\*|__|\`/g, "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Deterministic zero-LLM claim extractor for Phase 4 answer snapshots.
 * Parses bold list items, Markdown tables, or web-backed summary sentences and pairs
 * them with retrieved `webSearch` URLs at answer save time (~0.1ms, 0 extra tokens).
 */
export function extractAnswerClaims(
  rawContent: string,
  toolInvocations?: StoredToolInvocation[]
): { claims: SnapshotClaim[]; sourceUrls: string[] } {
  const clean = stripThoughts(rawContent);
  if (!clean) return { claims: [], sourceUrls: [] };

  const sources = collectSources(clean, toolInvocations);
  const claims: SnapshotClaim[] = [];
  const seenKeys = new Set<string>();

  const pushClaim = (entity: string, attribute: string, value: string) => {
    const cleanEntity = normalizeClaimText(entity).slice(0, 80);
    const cleanAttr = normalizeClaimText(attribute).slice(0, 60) || "status";
    const cleanVal = normalizeClaimText(value).slice(0, 180);
    if (!cleanEntity || !cleanVal) return;

    const dedupeKey = `${cleanEntity.toLowerCase()}|${cleanVal.toLowerCase().slice(0, 40)}`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);

    const sourceUrl = matchBestSourceUrl(cleanEntity, value, sources);
    claims.push({
      entity: cleanEntity,
      attribute: cleanAttr,
      value: cleanVal,
      ...(sourceUrl ? { sourceUrl } : {}),
    });
  };

  const lines = clean.split(/\r?\n/);

  // Pass 1: Extract structured Markdown table rows
  let tableHeaders: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith("|") || !line.includes("|")) {
      tableHeaders = [];
      continue;
    }
    const cells = line
      .slice(1, line.endsWith("|") ? -1 : undefined)
      .split("|")
      .map((c) => c.trim());

    if (cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c))) {
      continue;
    }

    if (tableHeaders.length === 0) {
      const nextLine = (lines[i + 1] || "").trim();
      if (nextLine.startsWith("|") && /-{2,}/.test(nextLine)) {
        tableHeaders = cells.map(normalizeClaimText);
      }
      continue;
    }

    if (cells.length >= 2 && cells[0]) {
      const entity = cells[0];
      const attr = tableHeaders.slice(1).filter(Boolean).join(" / ") || "details";
      const val = cells.slice(1).map(normalizeClaimText).filter(Boolean).join(" | ");
      pushClaim(entity, attr, val);
    }
  }

  // Pass 2: Extract numbered or bulleted **Entity** claims
  if (claims.length < MAX_CLAIMS_PER_SNAPSHOT) {
    const bulletEntityRe =
      /^(?:[-*]|\d+\.)\s+\*\*([^*]{2,80})\*\*(?:\s*\(([^)]{1,60})\))?\s*[:\-—–]?\s*(.+)$/;
    for (const rawLine of lines) {
      const m = rawLine.trim().match(bulletEntityRe);
      if (!m) continue;
      const entity = m[1];
      const qualifier = m[2];
      const rest = m[3];
      const attribute = qualifier
        ? qualifier
        : /\$|€|₹|pricing|price|cost|plan|tier|month|seat/i.test(rest)
        ? "pricing"
        : /lts|version|release|eol|support|ship/i.test(rest)
        ? "version/status"
        : "summary";
      pushClaim(entity, attribute, rest);
      if (claims.length >= MAX_CLAIMS_PER_SNAPSHOT) break;
    }
  }

  // Pass 3: If webSearch ran OR prose contains bold factual entities/prices/versions, capture summary claim
  const hasWebSearch = (toolInvocations || []).some((inv) => inv.toolName === "webSearch");
  const inlineBoldEntities = Array.from(clean.matchAll(/\*\*([^*]{2,60})\*\*/g))
    .map((m) => normalizeClaimText(m[1]))
    .filter(Boolean);
  const hasFactualSignals =
    hasWebSearch || inlineBoldEntities.length > 0 || /(?:\$\d+|\bv\d+|LTS|pricing|per month)/i.test(clean);

  if (claims.length === 0 && hasFactualSignals) {
    const firstSubstantiveLine =
      lines
        .map((l) => normalizeClaimText(l.replace(/^(?:[-*]|\d+\.|#+)\s+/, "")))
        .find((l) => l.length >= 16) || normalizeClaimText(clean);
    const webQuery =
      inlineBoldEntities.slice(0, 3).join(", ") ||
      String(
        (toolInvocations || []).find((inv) => inv.toolName === "webSearch")?.args?.query || "answer"
      ).slice(0, 60);
    pushClaim(webQuery, "factual_summary", firstSubstantiveLine);
  }

  return {
    claims: claims.slice(0, MAX_CLAIMS_PER_SNAPSHOT),
    sourceUrls: sources.map((s) => s.url).slice(0, 8),
  };
}

export function saveAnswerSnapshot(params: {
  messageId: string;
  sessionId: string;
  asOfUtc: string;
  timeZone: string;
  claims: SnapshotClaim[];
  sourceUrls: string[];
  userId?: string;
}): AnswerSnapshotRecord | null {
  const {
    messageId,
    sessionId,
    asOfUtc,
    timeZone,
    claims,
    sourceUrls,
    userId = DEFAULT_USER_ID,
  } = params;

  if (claims.length === 0 && sourceUrls.length === 0) return null;

  const db = getDb();
  const id = uuidv4();
  const asOfLocalDate = getYmdInTimeZone(asOfUtc, timeZone);

  db.prepare(
    `INSERT INTO answer_snapshots
      (id, messageId, sessionId, userId, asOfUtc, asOfLocalDate, timeZone, claimsJson, sourceUrlsJson, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    messageId,
    sessionId,
    userId,
    asOfUtc,
    asOfLocalDate,
    timeZone,
    JSON.stringify(claims),
    JSON.stringify(sourceUrls),
    asOfUtc
  );

  return {
    id,
    messageId,
    sessionId,
    userId,
    asOfUtc,
    asOfLocalDate,
    timeZone,
    claims,
    sourceUrls,
    createdAt: asOfUtc,
  };
}

export function getSnapshotsByMessageIds(messageIds: string[]): Map<string, AnswerSnapshotRecord> {
  const result = new Map<string, AnswerSnapshotRecord>();
  const cleanIds = messageIds.filter(Boolean);
  if (cleanIds.length === 0) return result;

  const db = getDb();
  const placeholders = cleanIds.map(() => "?").join(", ");
  try {
    const rows = db
      .prepare(
        `SELECT id, messageId, sessionId, userId, asOfUtc, asOfLocalDate, timeZone, claimsJson, sourceUrlsJson, createdAt
         FROM answer_snapshots
         WHERE messageId IN (${placeholders})`
      )
      .all(...cleanIds) as Array<{
      id: string;
      messageId: string;
      sessionId: string;
      userId: string;
      asOfUtc: string;
      asOfLocalDate: string;
      timeZone: string;
      claimsJson: string;
      sourceUrlsJson: string;
      createdAt: string;
    }>;

    for (const r of rows || []) {
      let claims: SnapshotClaim[] = [];
      let sourceUrls: string[] = [];
      try {
        claims = JSON.parse(r.claimsJson) as SnapshotClaim[];
      } catch {
        claims = [];
      }
      try {
        sourceUrls = JSON.parse(r.sourceUrlsJson) as string[];
      } catch {
        sourceUrls = [];
      }
      result.set(r.messageId, {
        id: r.id,
        messageId: r.messageId,
        sessionId: r.sessionId,
        userId: r.userId,
        asOfUtc: r.asOfUtc,
        asOfLocalDate: r.asOfLocalDate,
        timeZone: r.timeZone,
        claims,
        sourceUrls,
        createdAt: r.createdAt,
      });
    }
  } catch {
    // Non-fatal if snapshot table has no entries yet
  }
  return result;
}
