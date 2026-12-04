import path from "path";
import { v4 as uuidv4 } from "uuid";
import { previousMonday, previousTuesday } from "date-fns";

const DB_PATH = path.resolve(process.cwd(), process.env.SQLITE_DB_PATH?.trim() || "local.sqlite");

let db;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const BetterSqlite3 = (await import("better-sqlite3")).default;
  db = new BetterSqlite3(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
} catch {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { DatabaseSync } = await import("node:sqlite");
  db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
}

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
  CREATE INDEX IF NOT EXISTS idx_messages_parent ON messages(parentUserMessageId);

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

db.prepare(`DELETE FROM answer_snapshots WHERE sessionId = ?`).run(sessionId);
db.prepare(`DELETE FROM messages WHERE sessionId = ?`).run(sessionId);
db.prepare(`DELETE FROM sessions WHERE id = ?`).run(sessionId);

db.prepare(`INSERT INTO sessions (id, userId, title, createdAt) VALUES (?, 'default', ?, ?)`).run(
  sessionId,
  "Demo: Nov 3 / Postgres / 5 CRMs",
  nov3Date.toISOString()
);

const insertMsg = db.prepare(
  `INSERT INTO messages (id, sessionId, userId, role, content, createdAt, toolInvocations, status, parentUserMessageId)
   VALUES (?, ?, 'default', ?, ?, ?, NULL, 'complete', ?)`
);

const insertSnapshot = db.prepare(
  `INSERT INTO answer_snapshots (id, messageId, sessionId, userId, asOfUtc, asOfLocalDate, timeZone, claimsJson, sourceUrlsJson, createdAt)
   VALUES (?, ?, ?, 'default', ?, ?, 'UTC', ?, '[]', ?)`
);

function seedPair(userContent, assistantContent, tsDate, claims) {
  const userId = uuidv4();
  const assistantId = uuidv4();
  const userIso = tsDate.toISOString();
  const assistantIso = new Date(tsDate.getTime() + 60_000).toISOString();
  const localDate = assistantIso.slice(0, 10);

  insertMsg.run(userId, sessionId, "user", userContent, userIso, null);
  insertMsg.run(assistantId, sessionId, "assistant", assistantContent, assistantIso, userId);
  insertSnapshot.run(
    uuidv4(),
    assistantId,
    sessionId,
    assistantIso,
    localDate,
    JSON.stringify(claims),
    assistantIso
  );
}

seedPair(
  "What is the current latest Node.js LTS version and its support status?",
  "As of November 3, **Node.js v22 ('Jod')** just entered Active LTS (October 29, 2024) with **Node.js v20 ('Iron')** in Maintenance LTS, and newer releases such as v24 in the current release schedule.",
  nov3Date,
  [
    {
      entity: "Node.js v22 ('Jod')",
      attribute: "version/status",
      value: "Entered Active LTS (October 29, 2024)",
    },
    {
      entity: "Node.js v20 ('Iron')",
      attribute: "version/status",
      value: "Maintenance LTS",
    },
  ]
);

seedPair(
  "What are the best serverless Postgres hosting providers right now? Specifically Neon vs Supabase pricing?",
  "For serverless Postgres with branching, the two standout hosts are:\n- **Neon**: Free tier ($0), Launch plan ($19/month with 10 GiB storage and 300 compute hours), and Scale plan ($69/month with 50 GiB storage and 750 compute hours).\n- **Supabase**: Free tier ($0) and Pro plan ($25/month per organization with 8 GB database storage and $10 in compute credits).",
  lastTuesdayDate,
  [
    {
      entity: "Neon",
      attribute: "pricing",
      value: "Free tier ($0), Launch plan ($19/month, 10 GiB, 300 compute hours), Scale ($69/month)",
    },
    {
      entity: "Supabase",
      attribute: "pricing",
      value: "Free tier ($0), Pro plan ($25/month per organization, 8 GB storage)",
    },
  ]
);

seedPair(
  "We are shortlisting 5 CRM tools for a 20-person sales team: HubSpot Sales Hub, Pipedrive, Attio, Close, and Zoho CRM. What are their core mid-tier prices?",
  "Here is the 5-CRM shortlist for a 20-person sales team:\n1. **HubSpot Sales Hub** (Professional): ~$90–$100/seat/month\n2. **Pipedrive** (Professional): ~$49/seat/month\n3. **Attio** (Plus): ~$29–$34/seat/month\n4. **Close** (Startup/Professional): ~$49–$99/seat/month\n5. **Zoho CRM** (Enterprise): ~$40/seat/month",
  lastMondayDate,
  [
    { entity: "HubSpot Sales Hub", attribute: "Professional", value: "~$90-$100/seat/month" },
    { entity: "Pipedrive", attribute: "Professional", value: "~$49/seat/month" },
    { entity: "Attio", attribute: "Plus", value: "~$29-$34/seat/month" },
    { entity: "Close", attribute: "Startup/Professional", value: "~$49-$99/seat/month" },
    { entity: "Zoho CRM", attribute: "Enterprise", value: "~$40/seat/month" },
  ]
);

console.log(
  "[Seed Success] Created demo-temporal-session with Nov 3, Last Tuesday, and Monday turns + answer_snapshots."
);
