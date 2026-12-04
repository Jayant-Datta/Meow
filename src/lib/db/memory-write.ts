import { v4 as uuidv4 } from "uuid";
import { Clock, systemClock } from "../temporal/clock";
import {
  DEFAULT_TIMEZONE,
  getWeekdayInTimeZone,
  getYmdInTimeZone,
  shiftCalendarYmd,
} from "../temporal/calendar";
import { extractUserFactsFromText } from "./fact-extractor";
import { extractAnswerClaims, saveAnswerSnapshot } from "./snapshot-store";
import {
  DEFAULT_USER_ID,
  getDb,
  MessageRecord,
  MessageStatus,
  SessionRecord,
  StoredToolInvocation,
} from "./sqlite";

/**
 * Generates a concise title from the first user prompt.
 */
export function deriveChatTitle(text: string): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return "New Chat";
  return normalized.length > 48 ? `${normalized.slice(0, 45).trimEnd()}...` : normalized;
}

/**
 * Upserts a persistent Tier-0 user fact into `user_facts`.
 */
export function upsertUserFact(
  factKey: string,
  factValue: string,
  sourceSessionId?: string,
  updatedAt?: string | Date,
  clock: Clock = systemClock,
  userId: string = DEFAULT_USER_ID
): void {
  const cleanKey = factKey.trim().toLowerCase();
  const cleanVal = factValue.trim();
  if (!cleanKey || !cleanVal) return;

  const db = getDb();
  const ts = updatedAt
    ? updatedAt instanceof Date
      ? updatedAt.toISOString()
      : updatedAt
    : clock.now().toISOString();

  db.prepare(`
    INSERT INTO user_facts (factKey, factValue, userId, sourceSessionId, updatedAt)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(userId, factKey) DO UPDATE SET
      factValue = excluded.factValue,
      sourceSessionId = COALESCE(excluded.sourceSessionId, user_facts.sourceSessionId),
      updatedAt = excluded.updatedAt
  `).run(cleanKey, cleanVal, userId, sourceSessionId ?? null, ts);
}

/**
 * Creates a session in SQLite if it does not already exist.
 */
export function createSession(
  customId?: string,
  customCreatedAt?: string | Date,
  title?: string,
  clock: Clock = systemClock,
  userId: string = DEFAULT_USER_ID
): SessionRecord {
  const db = getDb();
  const id = customId || uuidv4();
  const createdAt = customCreatedAt
    ? customCreatedAt instanceof Date
      ? customCreatedAt.toISOString()
      : customCreatedAt
    : clock.now().toISOString();

  db.prepare(
    `INSERT OR IGNORE INTO sessions (id, userId, title, createdAt) VALUES (?, ?, ?, ?)`
  ).run(id, userId, title ?? null, createdAt);
  return { id, userId, ...(title ? { title } : {}), createdAt };
}

/**
 * Updates a session's title if it does not already have one.
 */
export function setSessionTitleIfEmpty(sessionId: string, rawText: string): void {
  const db = getDb();
  const title = deriveChatTitle(rawText);
  db.prepare(
    `UPDATE sessions SET title = ? WHERE id = ? AND (title IS NULL OR TRIM(title) = '')`
  ).run(title, sessionId);
}

export interface SaveMessageOptions {
  status?: MessageStatus;
  parentUserMessageId?: string | null;
  userId?: string;
  skipFactExtraction?: boolean;
  clock?: Clock;
  timeZone?: string;
  captureSnapshot?: boolean;
}

/**
 * Saves a message to SQLite with UUID, UTC timestamp, lifecycle status, and optional parent link.
 * Automatically updates `messages_fts`, extracts Tier-0 `user_facts` on user prompts, and
 * records zero-LLM structured `answer_snapshots` on factual assistant replies.
 */
export function saveMessage(
  sessionId: string,
  role: string,
  content: string,
  customId?: string,
  customCreatedAt?: string | Date,
  toolInvocations?: StoredToolInvocation[],
  latencyMs?: number,
  options: SaveMessageOptions = {}
): MessageRecord {
  const {
    status = "complete",
    parentUserMessageId = null,
    userId = DEFAULT_USER_ID,
    skipFactExtraction = false,
    clock = systemClock,
    timeZone = DEFAULT_TIMEZONE,
    captureSnapshot = true,
  } = options;

  const db = getDb();
  const id = customId || uuidv4();
  const createdAt = customCreatedAt
    ? customCreatedAt instanceof Date
      ? customCreatedAt.toISOString()
      : customCreatedAt
    : clock.now().toISOString();

  createSession(sessionId, createdAt, undefined, clock, userId);

  if (role === "user" && content.trim()) {
    setSessionTitleIfEmpty(sessionId, content);

    if (!skipFactExtraction) {
      const facts = extractUserFactsFromText(content);
      for (const fact of facts) {
        upsertUserFact(fact.factKey, fact.factValue, sessionId, createdAt, clock, userId);
      }
    }
  }

  const serializedTools =
    toolInvocations && toolInvocations.length > 0 ? JSON.stringify(toolInvocations) : null;

  db.prepare(
    `INSERT INTO messages (id, sessionId, userId, role, content, createdAt, toolInvocations, latencyMs, status, parentUserMessageId)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    sessionId,
    userId,
    role,
    content,
    createdAt,
    serializedTools,
    latencyMs ?? null,
    status,
    parentUserMessageId
  );

  if (role === "assistant" && status === "complete" && captureSnapshot && content.trim()) {
    const { claims, sourceUrls } = extractAnswerClaims(content, toolInvocations);
    if (claims.length > 0 || sourceUrls.length > 0) {
      saveAnswerSnapshot({
        messageId: id,
        sessionId,
        userId,
        asOfUtc: createdAt,
        timeZone,
        claims,
        sourceUrls,
      });
    }
  }

  return {
    id,
    sessionId,
    userId,
    role: role as MessageRecord["role"],
    content,
    createdAt,
    status,
    parentUserMessageId,
    ...(toolInvocations && toolInvocations.length > 0 ? { toolInvocations } : {}),
    ...(typeof latencyMs === "number" ? { latencyMs } : {}),
  };
}

/**
 * Updates the lifecycle status (`pending` | `complete` | `cancelled` | `error`) of an existing message.
 */
export function updateMessageStatus(messageId: string, status: MessageStatus): void {
  if (!messageId) return;
  const db = getDb();
  db.prepare(`UPDATE messages SET status = ? WHERE id = ?`).run(status, messageId);
}

export function deleteSession(sessionId: string, userId?: string): void {
  const db = getDb();
  if (userId) {
    db.prepare(`DELETE FROM answer_snapshots WHERE sessionId = ? AND userId = ?`).run(sessionId, userId);
    db.prepare(`DELETE FROM messages WHERE sessionId = ? AND userId = ?`).run(sessionId, userId);
    db.prepare(`DELETE FROM sessions WHERE id = ? AND userId = ?`).run(sessionId, userId);
    db.prepare(`DELETE FROM user_facts WHERE sourceSessionId = ? AND userId = ?`).run(sessionId, userId);
    return;
  }
  db.prepare(`DELETE FROM answer_snapshots WHERE sessionId = ?`).run(sessionId);
  db.prepare(`DELETE FROM messages WHERE sessionId = ?`).run(sessionId);
  db.prepare(`DELETE FROM sessions WHERE id = ?`).run(sessionId);
  db.prepare(`DELETE FROM user_facts WHERE sourceSessionId = ?`).run(sessionId);
}

export function deleteAllSessions(userId?: string): void {
  const db = getDb();
  if (userId) {
    db.prepare(`DELETE FROM answer_snapshots WHERE userId = ?`).run(userId);
    db.prepare(`DELETE FROM messages WHERE userId = ?`).run(userId);
    db.prepare(`DELETE FROM sessions WHERE userId = ?`).run(userId);
    db.prepare(`DELETE FROM user_facts WHERE userId = ?`).run(userId);
    return;
  }
  db.prepare(`DELETE FROM answer_snapshots`).run();
  db.prepare(`DELETE FROM messages`).run();
  db.prepare(`DELETE FROM sessions`).run();
  db.prepare(`DELETE FROM user_facts`).run();
}

function getMostRecentNov3(now: Date): Date {
  const year = now.getUTCFullYear();
  const candidate = new Date(Date.UTC(year, 10, 3, 10, 15, 0));
  if (candidate.getTime() > now.getTime()) {
    return new Date(Date.UTC(year - 1, 10, 3, 10, 15, 0));
  }
  return candidate;
}

function getMostRecentStrictWeekdayUtc(now: Date, targetWeekday: number, hourUtc: number, minuteUtc: number): Date {
  const todayYmd = getYmdInTimeZone(now, "UTC");
  const todayDay = getWeekdayInTimeZone(now, "UTC");
  let diff = (todayDay - targetWeekday + 7) % 7;
  if (diff === 0) diff = 7;
  const targetYmd = shiftCalendarYmd(todayYmd, -diff);
  const [y, m, d] = targetYmd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hourUtc, minuteUtc, 0));
}

export function seedDemoTimeline(
  clock: Clock = systemClock,
  timeZone: string = DEFAULT_TIMEZONE,
  userId: string = DEFAULT_USER_ID
): { sessionId: string; count: number } {
  const sessionId =
    userId === DEFAULT_USER_ID ? "demo-temporal-session" : `demo-${userId}`;
  const now = clock.now();

  const nov3Date = getMostRecentNov3(now);
  const nov3ReplyDate = new Date(nov3Date.getTime() + 60_000);

  const lastTuesdayDate = getMostRecentStrictWeekdayUtc(now, 2, 14, 30);
  const lastTuesdayReplyDate = new Date(lastTuesdayDate.getTime() + 60_000);

  const lastMondayDate = getMostRecentStrictWeekdayUtc(now, 1, 11, 0);
  const lastMondayReplyDate = new Date(lastMondayDate.getTime() + 60_000);

  deleteSession(sessionId, userId);
  createSession(sessionId, nov3Date, "Demo: Nov 3 / Postgres / 5 CRMs", clock, userId);

  const u1 = saveMessage(
    sessionId,
    "user",
    "What is the current latest Node.js LTS version and its support status?",
    uuidv4(),
    nov3Date,
    undefined,
    undefined,
    { status: "complete", clock, timeZone, userId }
  );
  saveMessage(
    sessionId,
    "assistant",
    "As of November 3, **Node.js v22 ('Jod')** just entered Active LTS (October 29, 2024) with **Node.js v20 ('Iron')** in Maintenance LTS, and newer releases such as v24 in the current release schedule.",
    uuidv4(),
    nov3ReplyDate,
    undefined,
    undefined,
    { status: "complete", parentUserMessageId: u1.id, clock, timeZone, userId }
  );

  const u2 = saveMessage(
    sessionId,
    "user",
    "What are the best serverless Postgres hosting providers right now? Specifically Neon vs Supabase pricing?",
    uuidv4(),
    lastTuesdayDate,
    undefined,
    undefined,
    { status: "complete", clock, timeZone, userId }
  );
  saveMessage(
    sessionId,
    "assistant",
    "For serverless Postgres with branching, the two standout hosts are:\n- **Neon**: Free tier ($0), Launch plan ($19/month with 10 GiB storage and 300 compute hours), and Scale plan ($69/month with 50 GiB storage and 750 compute hours).\n- **Supabase**: Free tier ($0) and Pro plan ($25/month per organization with 8 GB database storage and $10 in compute credits).",
    uuidv4(),
    lastTuesdayReplyDate,
    undefined,
    undefined,
    { status: "complete", parentUserMessageId: u2.id, clock, timeZone, userId }
  );

  const u3 = saveMessage(
    sessionId,
    "user",
    "We are shortlisting 5 CRM tools for a 20-person sales team: HubSpot Sales Hub, Pipedrive, Attio, Close, and Zoho CRM. What are their core mid-tier prices?",
    uuidv4(),
    lastMondayDate,
    undefined,
    undefined,
    { status: "complete", clock, timeZone, userId }
  );
  saveMessage(
    sessionId,
    "assistant",
    "Here is the 5-CRM shortlist for a 20-person sales team:\n1. **HubSpot Sales Hub** (Professional): ~$90–$100/seat/month\n2. **Pipedrive** (Professional): ~$49/seat/month\n3. **Attio** (Plus): ~$29–$34/seat/month\n4. **Close** (Startup/Professional): ~$49–$99/seat/month\n5. **Zoho CRM** (Enterprise): ~$40/seat/month",
    uuidv4(),
    lastMondayReplyDate,
    undefined,
    undefined,
    { status: "complete", parentUserMessageId: u3.id, clock, timeZone, userId }
  );

  return { sessionId, count: 6 };
}
