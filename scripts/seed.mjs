import path from "path";
import { v4 as uuidv4 } from "uuid";
import { previousMonday, previousTuesday } from "date-fns";

const DB_PATH = path.resolve(process.cwd(), "local.sqlite");

let db;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const BetterSqlite3 = (await import("better-sqlite3")).default;
  db = new BetterSqlite3(DB_PATH);
  db.pragma("journal_mode = WAL");
} catch {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { DatabaseSync } = await import("node:sqlite");
  db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL;");
}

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

try {
  const sessionCols = db.prepare(`PRAGMA table_info(sessions)`).all();
  if (!sessionCols.some((c) => c.name === "title")) {
    db.exec(`ALTER TABLE sessions ADD COLUMN title TEXT`);
  }
  const cols = db.prepare(`PRAGMA table_info(messages)`).all();
  if (!cols.some((c) => c.name === "toolInvocations")) {
    db.exec(`ALTER TABLE messages ADD COLUMN toolInvocations TEXT`);
  }
  if (!cols.some((c) => c.name === "latencyMs")) {
    db.exec(`ALTER TABLE messages ADD COLUMN latencyMs INTEGER`);
  }
} catch {
  // ignore
}

const sessionId = "demo-temporal-session";
const now = new Date();

function getMostRecentNov3(refDate) {
  const year = refDate.getUTCFullYear();
  const candidate = new Date(Date.UTC(year, 10, 3, 10, 15, 0));
  if (candidate.getTime() > refDate.getTime()) {
    return new Date(Date.UTC(year - 1, 10, 3, 10, 15, 0));
  }
  return candidate;
}

const nov3Date = getMostRecentNov3(now);
const lastTuesdayDate = previousTuesday(now);
lastTuesdayDate.setUTCHours(14, 30, 0, 0);
const lastMondayDate = previousMonday(now);
lastMondayDate.setUTCHours(11, 0, 0, 0);

db.prepare(`DELETE FROM messages WHERE sessionId = ?`).run(sessionId);
db.prepare(`DELETE FROM sessions WHERE id = ?`).run(sessionId);

db.prepare(`INSERT INTO sessions (id, title, createdAt) VALUES (?, ?, ?)`).run(
  sessionId,
  "Demo: Nov 3 / Postgres / 5 CRMs",
  nov3Date.toISOString()
);

const insertStmt = db.prepare(
  `INSERT INTO messages (id, sessionId, role, content, createdAt, toolInvocations) VALUES (?, ?, ?, ?, ?, NULL)`
);

insertStmt.run(
  uuidv4(),
  sessionId,
  "user",
  "What is the current latest Node.js LTS version and its support status?",
  nov3Date.toISOString()
);
insertStmt.run(
  uuidv4(),
  sessionId,
  "assistant",
  "As of November 3, **Node.js v22 ('Jod')** just entered Active LTS (October 29, 2024) with **Node.js v20 ('Iron')** in Maintenance LTS, and newer releases such as v24 in the current release schedule.",
  new Date(nov3Date.getTime() + 60_000).toISOString()
);

insertStmt.run(
  uuidv4(),
  sessionId,
  "user",
  "What are the best serverless Postgres hosting providers right now? Specifically Neon vs Supabase pricing?",
  lastTuesdayDate.toISOString()
);
insertStmt.run(
  uuidv4(),
  sessionId,
  "assistant",
  "For serverless Postgres with branching, the two standout hosts are:\n- **Neon**: Free tier ($0), Launch plan ($19/month with 10 GiB storage and 300 compute hours), and Scale plan ($69/month with 50 GiB storage and 750 compute hours).\n- **Supabase**: Free tier ($0) and Pro plan ($25/month per organization with 8 GB database storage and $10 in compute credits).",
  new Date(lastTuesdayDate.getTime() + 60_000).toISOString()
);

insertStmt.run(
  uuidv4(),
  sessionId,
  "user",
  "We are shortlisting 5 CRM tools for a 20-person sales team: HubSpot Sales Hub, Pipedrive, Attio, Close, and Zoho CRM. What are their core mid-tier prices?",
  lastMondayDate.toISOString()
);
insertStmt.run(
  uuidv4(),
  sessionId,
  "assistant",
  "Here is the 5-CRM shortlist for a 20-person sales team:\n1. **HubSpot Sales Hub** (Professional): ~$90–$100/seat/month\n2. **Pipedrive** (Professional): ~$49/seat/month\n3. **Attio** (Plus): ~$29–$34/seat/month\n4. **Close** (Startup/Professional): ~$49–$99/seat/month\n5. **Zoho CRM** (Enterprise): ~$40/seat/month",
  new Date(lastMondayDate.getTime() + 60_000).toISOString()
);

console.log("[Seed Success] Created demo-temporal-session with Nov 3, Last Tuesday, and Monday events.");
