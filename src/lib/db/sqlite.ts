import path from "path";
import { extractUserFactsFromText } from "./fact-extractor";

export const DEFAULT_USER_ID = "default";

function resolveDbPath(): string {
  const override = process.env.SQLITE_DB_PATH?.trim();
  if (!override) return path.resolve(process.cwd(), "local.sqlite");
  return override === ":memory:" ? ":memory:" : path.resolve(override);
}

export interface SessionRecord {
  id: string;
  userId?: string;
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

export type MessageStatus = "pending" | "complete" | "cancelled" | "error";

export interface MessageRecord {
  id: string;
  sessionId: string;
  userId?: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  createdAt: string;
  toolInvocations?: StoredToolInvocation[];
  latencyMs?: number;
  status?: MessageStatus;
  parentUserMessageId?: string | null;
}

export interface SnapshotClaim {
  entity: string;
  attribute: string;
  value: string;
  sourceUrl?: string;
}

export interface AnswerSnapshotRecord {
  id: string;
  messageId: string;
  sessionId: string;
  userId: string;
  asOfUtc: string;
  asOfLocalDate: string;
  timeZone: string;
  claims: SnapshotClaim[];
  sourceUrls: string[];
  createdAt: string;
}

export interface CrossChatMemoryMatch {
  sessionId: string;
  sessionTitle: string;
  userMessageId?: string;
  userContent: string;
  userCreatedAt: string;
  userStatus?: MessageStatus;
  assistantMessageId?: string;
  assistantContent?: string;
  assistantCreatedAt?: string;
  snapshot?: AnswerSnapshotRecord;
  matchType?: "date" | "fts" | "recent";
}

export interface UserFactRecord {
  factKey: string;
  factValue: string;
  userId?: string;
  sourceSessionId?: string | null;
  updatedAt: string;
}

export interface UnifiedDatabase {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
    get(...params: unknown[]): unknown;
  };
  pragma?(pragmaStr: string): unknown;
  close?(): void;
}

declare global {
  // eslint-disable-next-line no-var
  var _sqliteDb: UnifiedDatabase | undefined;
  // eslint-disable-next-line no-var
  var _sqliteDbPath: string | undefined;
}

export function initSchema(db: UnifiedDatabase) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL DEFAULT 'default',
      title TEXT,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      sessionId TEXT NOT NULL,
      userId TEXT NOT NULL DEFAULT 'default',
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      toolInvocations TEXT,
      latencyMs INTEGER,
      status TEXT NOT NULL DEFAULT 'complete',
      parentUserMessageId TEXT,
      FOREIGN KEY (sessionId) REFERENCES sessions(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(userId);
    CREATE INDEX IF NOT EXISTS idx_messages_session_time ON messages(sessionId, createdAt);
    CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(createdAt);
    CREATE INDEX IF NOT EXISTS idx_messages_user_created ON messages(userId, createdAt);

    CREATE TABLE IF NOT EXISTS user_facts (
      factKey TEXT NOT NULL,
      factValue TEXT NOT NULL,
      userId TEXT NOT NULL DEFAULT 'default',
      sourceSessionId TEXT,
      updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (userId, factKey)
    );

    CREATE TABLE IF NOT EXISTS answer_snapshots (
      id TEXT PRIMARY KEY,
      messageId TEXT NOT NULL,
      sessionId TEXT NOT NULL,
      userId TEXT NOT NULL DEFAULT 'default',
      asOfUtc TEXT NOT NULL,
      asOfLocalDate TEXT NOT NULL,
      timeZone TEXT NOT NULL DEFAULT 'UTC',
      claimsJson TEXT NOT NULL,
      sourceUrlsJson TEXT NOT NULL,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (messageId) REFERENCES messages(id) ON DELETE CASCADE,
      FOREIGN KEY (sessionId) REFERENCES sessions(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_snapshots_message ON answer_snapshots(messageId);
    CREATE INDEX IF NOT EXISTS idx_snapshots_session ON answer_snapshots(sessionId);
  `);

  // Safe column migrations for pre-existing local.sqlite files
  try {
    const sessionCols = db.prepare(`PRAGMA table_info(sessions)`).all() as Array<{ name: string }>;
    if (!sessionCols.some((c) => c.name === "title")) {
      db.exec(`ALTER TABLE sessions ADD COLUMN title TEXT`);
    }
    if (!sessionCols.some((c) => c.name === "userId")) {
      db.exec(`ALTER TABLE sessions ADD COLUMN userId TEXT NOT NULL DEFAULT 'default'`);
    }

    const msgCols = db.prepare(`PRAGMA table_info(messages)`).all() as Array<{ name: string }>;
    if (!msgCols.some((c) => c.name === "toolInvocations")) {
      db.exec(`ALTER TABLE messages ADD COLUMN toolInvocations TEXT`);
    }
    if (!msgCols.some((c) => c.name === "latencyMs")) {
      db.exec(`ALTER TABLE messages ADD COLUMN latencyMs INTEGER`);
    }
    if (!msgCols.some((c) => c.name === "userId")) {
      db.exec(`ALTER TABLE messages ADD COLUMN userId TEXT NOT NULL DEFAULT 'default'`);
    }
    if (!msgCols.some((c) => c.name === "status")) {
      db.exec(`ALTER TABLE messages ADD COLUMN status TEXT NOT NULL DEFAULT 'complete'`);
    }
    if (!msgCols.some((c) => c.name === "parentUserMessageId")) {
      db.exec(`ALTER TABLE messages ADD COLUMN parentUserMessageId TEXT`);
    }

    db.exec(`CREATE INDEX IF NOT EXISTS idx_messages_parent ON messages(parentUserMessageId)`);

    const factCols = db.prepare(`PRAGMA table_info(user_facts)`).all() as Array<{ name: string }>;
    if (!factCols.some((c) => c.name === "userId")) {
      db.exec(`ALTER TABLE user_facts ADD COLUMN userId TEXT NOT NULL DEFAULT 'default'`);
    }

    db.exec(`CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(userId)`);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_messages_user_created ON messages(userId, createdAt)`);

    // Upgrade legacy single-column PK `factKey TEXT PRIMARY KEY` -> composite `(userId, factKey)`
    const factTableRow = db
      .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'user_facts'`)
      .get() as { sql?: string } | undefined;
    if (factTableRow?.sql && !/PRIMARY\s+KEY\s*\(\s*userId\s*,\s*factKey\s*\)/i.test(factTableRow.sql)) {
      db.exec(`
        BEGIN IMMEDIATE;
        CREATE TABLE user_facts_v2 (
          factKey TEXT NOT NULL,
          factValue TEXT NOT NULL,
          userId TEXT NOT NULL DEFAULT 'default',
          sourceSessionId TEXT,
          updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (userId, factKey)
        );
        INSERT OR REPLACE INTO user_facts_v2 (factKey, factValue, userId, sourceSessionId, updatedAt)
        SELECT factKey, factValue, COALESCE(NULLIF(TRIM(userId), ''), 'default'), sourceSessionId, updatedAt
        FROM user_facts;
        DROP TABLE user_facts;
        ALTER TABLE user_facts_v2 RENAME TO user_facts;
        COMMIT;
      `);
    }
  } catch (err) {
    console.warn("Schema check warning:", err);
  }

  // Tier 2 Search Index: FTS5 Virtual Table with Porter Stemming + INSERT/UPDATE/DELETE Triggers
  try {
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
        content,
        message_id UNINDEXED,
        session_id UNINDEXED,
        role UNINDEXED,
        tokenize = 'porter unicode61'
      );

      CREATE TRIGGER IF NOT EXISTS trg_messages_fts_insert
      AFTER INSERT ON messages
      WHEN TRIM(new.content) != ''
      BEGIN
        INSERT INTO messages_fts(rowid, content, message_id, session_id, role)
        VALUES (new.rowid, new.content, new.id, new.sessionId, new.role);
      END;

      CREATE TRIGGER IF NOT EXISTS trg_messages_fts_delete
      AFTER DELETE ON messages
      BEGIN
        DELETE FROM messages_fts WHERE rowid = old.rowid;
      END;

      CREATE TRIGGER IF NOT EXISTS trg_messages_fts_update
      AFTER UPDATE OF content, sessionId, role ON messages
      BEGIN
        DELETE FROM messages_fts WHERE rowid = old.rowid;
        INSERT INTO messages_fts(rowid, content, message_id, session_id, role)
        SELECT new.rowid, new.content, new.id, new.sessionId, new.role
        WHERE TRIM(new.content) != '';
      END;
    `);

    // One-time idempotent backfill for any existing messages missing from FTS5
    db.exec(`
      INSERT INTO messages_fts(rowid, content, message_id, session_id, role)
      SELECT m.rowid, m.content, m.id, m.sessionId, m.role
      FROM messages m
      WHERE TRIM(m.content) != ''
        AND NOT EXISTS (SELECT 1 FROM messages_fts f WHERE f.rowid = m.rowid);
    `);
  } catch (ftsErr) {
    console.warn("FTS5 initialization warning:", ftsErr);
  }

  // One-time Tier-0 backfill of persistent user_facts from existing history
  try {
    const factCountRow = db
      .prepare(`SELECT COUNT(*) as cnt FROM user_facts`)
      .get() as { cnt?: number } | undefined;

    if ((factCountRow?.cnt ?? 0) === 0) {
      const existingUsers = db
        .prepare(
          `SELECT sessionId, content, createdAt
           FROM messages
           WHERE role = 'user'
           ORDER BY datetime(createdAt) ASC, rowid ASC`
        )
        .all() as Array<{ sessionId: string; content: string; createdAt: string }>;

      const upsertStmt = db.prepare(`
        INSERT INTO user_facts (factKey, factValue, userId, sourceSessionId, updatedAt)
        VALUES (?, ?, 'default', ?, ?)
        ON CONFLICT(userId, factKey) DO UPDATE SET
          factValue = excluded.factValue,
          sourceSessionId = excluded.sourceSessionId,
          updatedAt = excluded.updatedAt
      `);

      for (const row of existingUsers) {
        const extracted = extractUserFactsFromText(row.content);
        for (const fact of extracted) {
          upsertStmt.run(fact.factKey, fact.factValue, row.sessionId, row.createdAt);
        }
      }
    }
  } catch (factBackfillErr) {
    console.warn("user_facts backfill warning:", factBackfillErr);
  }
}

export function createDbInstance(dbPath: string = resolveDbPath()): UnifiedDatabase {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const BetterSqlite3 = require("better-sqlite3");
    const db = new BetterSqlite3(dbPath);
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    initSchema(db);
    return db;
  } catch (betterSqliteErr) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { DatabaseSync } = require("node:sqlite");
      const db = new DatabaseSync(dbPath);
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
  const targetPath = resolveDbPath();
  if (global._sqliteDb && global._sqliteDbPath === targetPath) {
    return global._sqliteDb;
  }

  if (global._sqliteDb && global._sqliteDbPath !== targetPath) {
    try {
      global._sqliteDb.close?.();
    } catch {
      // Ignore close errors during path switches in tests
    }
    global._sqliteDb = undefined;
  }

  global._sqliteDb = createDbInstance(targetPath);
  global._sqliteDbPath = targetPath;
  return global._sqliteDb;
}

export function resetDbConnection(): void {
  if (global._sqliteDb) {
    try {
      global._sqliteDb.close?.();
    } catch {
      // ignore
    }
    global._sqliteDb = undefined;
    global._sqliteDbPath = undefined;
  }
}
