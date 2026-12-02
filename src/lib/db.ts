import path from "path";
import { v4 as uuidv4 } from "uuid";
import { previousMonday, previousTuesday } from "date-fns";

const DB_PATH = path.resolve(process.cwd(), "local.sqlite");

export interface SessionRecord {
  id: string;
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
  `);

  // Safe migration for pre-existing local.sqlite files
  try {
    const cols = db.prepare(`PRAGMA table_info(messages)`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === "toolInvocations")) {
      db.exec(`ALTER TABLE messages ADD COLUMN toolInvocations TEXT`);
    }
    if (!cols.some((c) => c.name === "latencyMs")) {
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
    // Ensures `npm install && npm run dev` works seamlessly without C++ build tools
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

/**
 * Returns the cached singleton SQLite connection.
 * Caches in global scope during development to prevent "database locked" on hot reloads.
 */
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
 * Creates a session in SQLite if it does not already exist.
 */
export function createSession(customId?: string, customCreatedAt?: string | Date): SessionRecord {
  const db = getDb();
  const id = customId || uuidv4();
  const createdAt = customCreatedAt
    ? customCreatedAt instanceof Date
      ? customCreatedAt.toISOString()
      : customCreatedAt
    : new Date().toISOString();

  db.prepare(`INSERT OR IGNORE INTO sessions (id, createdAt) VALUES (?, ?)`).run(id, createdAt);
  return { id, createdAt };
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
 * Retrieves all sessions with their message counts and latest activity.
 */
export function getAllSessions(): Array<{
  id: string;
  createdAt: string;
  messageCount: number;
  lastMessage?: string;
}> {
  const db = getDb();
  const stmt = db.prepare(`
    SELECT 
      s.id,
      s.createdAt,
      COUNT(m.id) as messageCount,
      (SELECT content FROM messages WHERE sessionId = s.id ORDER BY datetime(createdAt) DESC, rowid DESC LIMIT 1) as lastMessage
    FROM sessions s
    LEFT JOIN messages m ON m.sessionId = s.id
    GROUP BY s.id
    ORDER BY datetime(s.createdAt) DESC
  `);

  return (stmt.all() || []) as Array<{
    id: string;
    createdAt: string;
    messageCount: number;
    lastMessage?: string;
  }>;
}

/**
 * Deletes a session and its associated messages.
 */
export function deleteSession(sessionId: string): void {
  const db = getDb();
  db.prepare(`DELETE FROM messages WHERE sessionId = ?`).run(sessionId);
  db.prepare(`DELETE FROM sessions WHERE id = ?`).run(sessionId);
}

/**
 * Computes the most recent November 3 on or before `now` in UTC.
 */
function getMostRecentNov3(now: Date): Date {
  const year = now.getUTCFullYear();
  const candidate = new Date(Date.UTC(year, 10, 3, 10, 15, 0));
  if (candidate.getTime() > now.getTime()) {
    return new Date(Date.UTC(year - 1, 10, 3, 10, 15, 0));
  }
  return candidate;
}

/**
 * Seeds chronological multi-topic history anchored to real calendar dates
 * matching all three Minimi Hiring Challenge test patterns:
 * - November 3 ("What did I ask you on 3 November? Is your answer still correct today?")
 * - Last Tuesday ("Last Tuesday I asked you about Postgres hosting. Has any pricing changed since then?")
 * - Monday ("On Monday we shortlisted 5 CRM tools for a 20-person sales team...")
 */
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
  createSession(sessionId, nov3Date);

  // Event 1: November 3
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

  // Event 2: Last Tuesday (Postgres Hosting)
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

  // Event 3: Monday (5 CRM Tools Shortlist for 20-person Sales Team)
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
