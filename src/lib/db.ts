import path from "path";
import { v4 as uuidv4 } from "uuid";
import { previousMonday, previousTuesday } from "date-fns";

const DB_PATH = path.resolve(process.cwd(), "local.sqlite");

export interface SessionRecord {
  id: string;
  title?: string;
  createdAt: string;
}

export interface StoredToolInvocation {
  state: "result";
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  result: unknown;
}

export interface MessageRecord {
  id: string;
  sessionId: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  createdAt: string;
  toolInvocations?: StoredToolInvocation[];
  latencyMs?: number;
}

export interface CrossChatMemoryMatch {
  sessionId: string;
  sessionTitle: string;
  userContent: string;
  userCreatedAt: string;
  assistantContent?: string;
  assistantCreatedAt?: string;
}

export interface UnifiedDatabase {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
    get(...params: unknown[]): unknown;
  };
  pragma?(pragmaStr: string): unknown;
}

declare global {
  // eslint-disable-next-line no-var
  var _sqliteDb: UnifiedDatabase | undefined;
}

function initSchema(db: UnifiedDatabase) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      title TEXT,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      sessionId TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      toolInvocations TEXT,
      latencyMs INTEGER,
      FOREIGN KEY (sessionId) REFERENCES sessions(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_messages_session_time ON messages(sessionId, createdAt);
    CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(createdAt);
  `);

  // Safe migrations for pre-existing local.sqlite files
  try {
    const sessionCols = db.prepare(`PRAGMA table_info(sessions)`).all() as Array<{ name: string }>;
    if (!sessionCols.some((c) => c.name === "title")) {
      db.exec(`ALTER TABLE sessions ADD COLUMN title TEXT`);
    }

    const msgCols = db.prepare(`PRAGMA table_info(messages)`).all() as Array<{ name: string }>;
    if (!msgCols.some((c) => c.name === "toolInvocations")) {
      db.exec(`ALTER TABLE messages ADD COLUMN toolInvocations TEXT`);
    }
    if (!msgCols.some((c) => c.name === "latencyMs")) {
      db.exec(`ALTER TABLE messages ADD COLUMN latencyMs INTEGER`);
    }
  } catch (err) {
    console.warn("Schema check warning:", err);
  }
}

function createDbInstance(): UnifiedDatabase {
  try {
    // Attempt native better-sqlite3 driver first
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const BetterSqlite3 = require("better-sqlite3");
    const db = new BetterSqlite3(DB_PATH);
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    initSchema(db);
    return db;
  } catch (betterSqliteErr) {
    // Graceful fallback to Node's built-in node:sqlite (Node 22.5+ / 24+)
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { DatabaseSync } = require("node:sqlite");
      const db = new DatabaseSync(DB_PATH);
      db.exec("PRAGMA journal_mode = WAL;");
      db.exec("PRAGMA foreign_keys = ON;");
      initSchema(db);
      return db;
    } catch (nodeSqliteErr) {
      console.error(
        "Fatal: Could not initialize either better-sqlite3 or node:sqlite",
        betterSqliteErr,
        nodeSqliteErr
      );
      throw betterSqliteErr;
    }
  }
}

export function getDb(): UnifiedDatabase {
  if (process.env.NODE_ENV === "production") {
    return createDbInstance();
  }

  if (!global._sqliteDb) {
    global._sqliteDb = createDbInstance();
  }

  return global._sqliteDb;
}

/**
 * Generates a concise title from the first user prompt.
 */
export function deriveChatTitle(text: string): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return "New Chat";
  return normalized.length > 48 ? `${normalized.slice(0, 45).trimEnd()}...` : normalized;
}

/**
 * Creates a session in SQLite if it does not already exist.
 */
export function createSession(
  customId?: string,
  customCreatedAt?: string | Date,
  title?: string
): SessionRecord {
  const db = getDb();
  const id = customId || uuidv4();
  const createdAt = customCreatedAt
    ? customCreatedAt instanceof Date
      ? customCreatedAt.toISOString()
      : customCreatedAt
    : new Date().toISOString();

  db.prepare(`INSERT OR IGNORE INTO sessions (id, title, createdAt) VALUES (?, ?, ?)`).run(
    id,
    title ?? null,
    createdAt
  );
  return { id, ...(title ? { title } : {}), createdAt };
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

/**
 * Saves a message to SQLite with a guaranteed unique UUID and strict ISO-8601 UTC timestamp.
 */
export function saveMessage(
  sessionId: string,
  role: string,
  content: string,
  customId?: string,
  customCreatedAt?: string | Date,
  toolInvocations?: StoredToolInvocation[],
  latencyMs?: number
): MessageRecord {
  const db = getDb();
  const id = customId || uuidv4();
  const createdAt = customCreatedAt
    ? customCreatedAt instanceof Date
      ? customCreatedAt.toISOString()
      : customCreatedAt
    : new Date().toISOString();

  createSession(sessionId);
  if (role === "user" && content.trim()) {
    setSessionTitleIfEmpty(sessionId, content);
  }

  const serializedTools =
    toolInvocations && toolInvocations.length > 0 ? JSON.stringify(toolInvocations) : null;

  db.prepare(
    `INSERT INTO messages (id, sessionId, role, content, createdAt, toolInvocations, latencyMs) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, sessionId, role, content, createdAt, serializedTools, latencyMs ?? null);

  return {
    id,
    sessionId,
    role: role as MessageRecord["role"],
    content,
    createdAt,
    ...(toolInvocations && toolInvocations.length > 0 ? { toolInvocations } : {}),
    ...(typeof latencyMs === "number" ? { latencyMs } : {}),
  };
}

/**
 * Fetches chronological message history for a session.
 */
export function getMessagesBySession(sessionId: string): MessageRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, sessionId, role, content, createdAt, toolInvocations, latencyMs
       FROM messages
       WHERE sessionId = ?
       ORDER BY datetime(createdAt) ASC, rowid ASC`
    )
    .all(sessionId) as Array<{
    id: string;
    sessionId: string;
    role: string;
    content: string;
    createdAt: string;
    toolInvocations?: string | null;
    latencyMs?: number | null;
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
      role: row.role as MessageRecord["role"],
      content: row.content,
      createdAt: row.createdAt,
      ...(parsedTools && parsedTools.length > 0 ? { toolInvocations: parsedTools } : {}),
      ...(typeof row.latencyMs === "number" ? { latencyMs: row.latencyMs } : {}),
    };
  });
}

/**
 * Retrieves all non-empty sessions sorted by most recent message activity.
 */
export function getAllSessions(): Array<{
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
        (SELECT content FROM messages WHERE sessionId = s.id AND role = 'user' ORDER BY datetime(createdAt) ASC, rowid ASC LIMIT 1) as firstUserMessage,
        (SELECT content FROM messages WHERE sessionId = s.id ORDER BY datetime(createdAt) DESC, rowid DESC LIMIT 1) as lastMessage
      FROM sessions s
      LEFT JOIN messages m ON m.sessionId = s.id
      GROUP BY s.id
      HAVING COUNT(m.id) > 0
      ORDER BY datetime(lastActivityAt) DESC
    `)
    .all() as Array<{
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
      (r.id === "demo-temporal-session"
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
 * Fast (<2ms) cross-chat temporal recall across other sessions.
 * Matches by target calendar date(s) first, then by topic keywords,
 * returning at most `limit` user+assistant pairs.
 */
export function findRelevantCrossChatMemories(
  excludeSessionId: string,
  targetDatesYmd: string[],
  keywords: string[],
  limit: number = 4
): CrossChatMemoryMatch[] {
  const db = getDb();
  const matchedUsers: Array<{
    id: string;
    sessionId: string;
    sessionTitle: string;
    content: string;
    createdAt: string;
  }> = [];
  const seenIds = new Set<string>();

  // 1. Exact date lookup (e.g. "2026-11-03", "2026-11-24")
  if (targetDatesYmd.length > 0) {
    const placeholders = targetDatesYmd.map(() => "?").join(", ");
    const dateRows = db
      .prepare(
        `SELECT m.id, m.sessionId, COALESCE(s.title, 'Past Chat') as sessionTitle, m.content, m.createdAt
         FROM messages m
         JOIN sessions s ON s.id = m.sessionId
         WHERE m.sessionId != ?
           AND m.role = 'user'
           AND substr(m.createdAt, 1, 10) IN (${placeholders})
         ORDER BY datetime(m.createdAt) DESC
         LIMIT ?`
      )
      .all(excludeSessionId, ...targetDatesYmd, limit) as typeof matchedUsers;

    for (const row of dateRows) {
      if (!seenIds.has(row.id)) {
        seenIds.add(row.id);
        matchedUsers.push(row);
      }
    }
  }

  // 2. Keyword lookup if fewer than `limit` date matches were found
  if (matchedUsers.length < limit && keywords.length > 0) {
    const likeClauses = keywords.map(() => `LOWER(m.content) LIKE ?`).join(" OR ");
    const likeParams = keywords.map((k) => `%${k.toLowerCase()}%`);
    const kwRows = db
      .prepare(
        `SELECT m.id, m.sessionId, COALESCE(s.title, 'Past Chat') as sessionTitle, m.content, m.createdAt
         FROM messages m
         JOIN sessions s ON s.id = m.sessionId
         WHERE m.sessionId != ?
           AND m.role = 'user'
           AND (${likeClauses})
         ORDER BY datetime(m.createdAt) DESC
         LIMIT ?`
      )
      .all(excludeSessionId, ...likeParams, limit - matchedUsers.length) as typeof matchedUsers;

    for (const row of kwRows) {
      if (!seenIds.has(row.id)) {
        seenIds.add(row.id);
        matchedUsers.push(row);
      }
    }
  }

  // Pair each matched user prompt with its immediate assistant reply in that session
  const replyStmt = db.prepare(
    `SELECT content, createdAt
     FROM messages
     WHERE sessionId = ?
       AND role = 'assistant'
       AND datetime(createdAt) >= datetime(?)
     ORDER BY datetime(createdAt) ASC, rowid ASC
     LIMIT 1`
  );

  return matchedUsers.slice(0, limit).map((u) => {
    const reply = replyStmt.get(u.sessionId, u.createdAt) as
      | { content: string; createdAt: string }
      | undefined;

    return {
      sessionId: u.sessionId,
      sessionTitle: u.sessionTitle,
      userContent: u.content,
      userCreatedAt: u.createdAt,
      assistantContent: reply?.content,
      assistantCreatedAt: reply?.createdAt,
    };
  });
}

export function deleteSession(sessionId: string): void {
  const db = getDb();
  db.prepare(`DELETE FROM messages WHERE sessionId = ?`).run(sessionId);
  db.prepare(`DELETE FROM sessions WHERE id = ?`).run(sessionId);
}

function getMostRecentNov3(now: Date): Date {
  const year = now.getUTCFullYear();
  const candidate = new Date(Date.UTC(year, 10, 3, 10, 15, 0));
  if (candidate.getTime() > now.getTime()) {
    return new Date(Date.UTC(year - 1, 10, 3, 10, 15, 0));
  }
  return candidate;
}

export function seedDemoTimeline(): { sessionId: string; count: number } {
  const sessionId = "demo-temporal-session";
  const now = new Date();

  const nov3Date = getMostRecentNov3(now);
  const nov3ReplyDate = new Date(nov3Date.getTime() + 60_000);

  const lastTuesdayDate = previousTuesday(now);
  lastTuesdayDate.setUTCHours(14, 30, 0, 0);
  const lastTuesdayReplyDate = new Date(lastTuesdayDate.getTime() + 60_000);

  const lastMondayDate = previousMonday(now);
  lastMondayDate.setUTCHours(11, 0, 0, 0);
  const lastMondayReplyDate = new Date(lastMondayDate.getTime() + 60_000);

  deleteSession(sessionId);
  createSession(sessionId, nov3Date, "Demo: Nov 3 / Postgres / 5 CRMs");

  saveMessage(
    sessionId,
    "user",
    "What is the current latest Node.js LTS version and its support status?",
    uuidv4(),
    nov3Date
  );
  saveMessage(
    sessionId,
    "assistant",
    "As of November 3, **Node.js v22 ('Jod')** just entered Active LTS (October 29, 2024) with **Node.js v20 ('Iron')** in Maintenance LTS, and newer releases such as v24 in the current release schedule.",
    uuidv4(),
    nov3ReplyDate
  );

  saveMessage(
    sessionId,
    "user",
    "What are the best serverless Postgres hosting providers right now? Specifically Neon vs Supabase pricing?",
    uuidv4(),
    lastTuesdayDate
  );
  saveMessage(
    sessionId,
    "assistant",
    "For serverless Postgres with branching, the two standout hosts are:\n- **Neon**: Free tier ($0), Launch plan ($19/month with 10 GiB storage and 300 compute hours), and Scale plan ($69/month with 50 GiB storage and 750 compute hours).\n- **Supabase**: Free tier ($0) and Pro plan ($25/month per organization with 8 GB database storage and $10 in compute credits).",
    uuidv4(),
    lastTuesdayReplyDate
  );

  saveMessage(
    sessionId,
    "user",
    "We are shortlisting 5 CRM tools for a 20-person sales team: HubSpot Sales Hub, Pipedrive, Attio, Close, and Zoho CRM. What are their core mid-tier prices?",
    uuidv4(),
    lastMondayDate
  );
  saveMessage(
    sessionId,
    "assistant",
    "Here is the 5-CRM shortlist for a 20-person sales team:\n1. **HubSpot Sales Hub** (Professional): ~$90–$100/seat/month\n2. **Pipedrive** (Professional): ~$49/seat/month\n3. **Attio** (Plus): ~$29–$34/seat/month\n4. **Close** (Startup/Professional): ~$49–$99/seat/month\n5. **Zoho CRM** (Enterprise): ~$40/seat/month",
    uuidv4(),
    lastMondayReplyDate
  );

  return { sessionId, count: 6 };
}
