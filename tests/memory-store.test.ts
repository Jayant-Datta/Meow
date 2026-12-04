import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { v4 as uuidv4 } from "uuid";
import { createFrozenClock } from "../src/lib/temporal/clock";
import { extractUserFactsFromText } from "../src/lib/db/fact-extractor";
import { getDb, resetDbConnection } from "../src/lib/db/sqlite";
import { extractAnswerClaims } from "../src/lib/db/snapshot-store";
import {
  deleteAllSessions,
  deleteSession,
  saveMessage,
  seedDemoTimeline,
  updateMessageStatus,
  upsertUserFact,
} from "../src/lib/db/memory-write";
import {
  executeMemorySearchTool,
  findCrossChatMemoriesByDates,
  getAllSessions,
  getAllUserFacts,
  getMessagesBySession,
} from "../src/lib/db/memory-read";

function withTempDb(fn: () => void) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "temporal-mem-test-"));
  const dbFile = path.join(tmpDir, "test.sqlite");
  const prevPath = process.env.SQLITE_DB_PATH;
  process.env.SQLITE_DB_PATH = dbFile;
  resetDbConnection();
  try {
    fn();
  } finally {
    resetDbConnection();
    if (prevPath === undefined) {
      delete process.env.SQLITE_DB_PATH;
    } else {
      process.env.SQLITE_DB_PATH = prevPath;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

test("fact extractor handles 'Hi, I'm Priya...' while ignoring 'I'm evaluating...' verbs", () => {
  const priyaFacts = extractUserFactsFromText(
    "Hi, I'm Priya, I'm a backend engineer in Pune, and I prefer short answers."
  );
  const map = new Map(priyaFacts.map((f) => [f.factKey, f.factValue]));
  assert.equal(map.get("name"), "Priya");
  assert.equal(map.get("role"), "backend engineer in Pune");
  assert.equal(map.get("preference"), "short answers");

  const falsePositiveFacts = extractUserFactsFromText(
    "I'm evaluating Postgres hosting providers for a side project. I'm also looking at CRMs."
  );
  assert.equal(
    falsePositiveFacts.some((f) => f.factKey === "name"),
    false
  );
});

test("cancelled (Stop) turn never falsely pairs with a subsequent turn's assistant reply", () => {
  withTempDb(() => {
    const clock = createFrozenClock("2026-12-04T04:36:49.000Z");
    const sessionA = uuidv4();
    const sessionB = uuidv4();

    // Cancelled user turn with no assistant reply
    const cancelledUser = saveMessage(
      sessionA,
      "user",
      "Write a 10-paragraph essay on distributed consensus",
      undefined,
      "2026-12-04T04:36:49.000Z",
      undefined,
      undefined,
      { status: "cancelled", clock, timeZone: "Asia/Kolkata" }
    );
    updateMessageStatus(cancelledUser.id, "cancelled");

    // Next turn in SAME session finishes cleanly
    const secondUser = saveMessage(
      sessionA,
      "user",
      "What is 2 + 2?",
      undefined,
      "2026-12-04T04:37:12.000Z",
      undefined,
      undefined,
      { status: "complete", clock, timeZone: "Asia/Kolkata" }
    );
    saveMessage(
      sessionA,
      "assistant",
      "2 + 2 equals 4.",
      undefined,
      "2026-12-04T04:37:14.000Z",
      undefined,
      1500,
      { status: "complete", parentUserMessageId: secondUser.id, clock, timeZone: "Asia/Kolkata" }
    );

    // Also test legacy turn (NULL parentUserMessageId + NULL/complete default) separated by intervening user turn
    const legacyStoppedId = uuidv4();
    const legacySession = uuidv4();
    saveMessage(
      legacySession,
      "user",
      "Explain Raft consensus in detail",
      legacyStoppedId,
      "2026-12-04T04:30:00.000Z",
      undefined,
      undefined,
      { status: "complete", clock, timeZone: "Asia/Kolkata" }
    );
    const legacyNextUser = saveMessage(
      legacySession,
      "user",
      "What is 3 + 3?",
      undefined,
      "2026-12-04T04:31:00.000Z",
      undefined,
      undefined,
      { status: "complete", clock, timeZone: "Asia/Kolkata" }
    );
    saveMessage(
      legacySession,
      "assistant",
      "3 + 3 equals 6.",
      undefined,
      "2026-12-04T04:31:02.000Z",
      undefined,
      100,
      { status: "complete", clock, timeZone: "Asia/Kolkata" }
    );
    assert.ok(legacyNextUser.id);

    // Inspect via catalog + read from a new session B
    const catalogRes = executeMemorySearchTool({
      currentSessionId: sessionB,
      mode: "catalog",
      clock,
      timeZone: "Asia/Kolkata",
    }) as { mode: string; catalog: string };
    assert.equal(catalogRes.mode, "catalog");
    // Catalog includes local HH:MM timestamp for accurate "when?" recall
    assert.match(catalogRes.catalog, /\|\d{4}-\d{2}-\d{2} \d{2}:\d{2}\|/);

    // Grab rowid of the cancelled distributed consensus prompt
    const db = getDb();
    const cancelledRow = db
      .prepare(`SELECT rowid FROM messages WHERE id = ?`)
      .get(cancelledUser.id) as { rowid: number };
    const legacyStoppedRow = db
      .prepare(`SELECT rowid FROM messages WHERE id = ?`)
      .get(legacyStoppedId) as { rowid: number };

    const readRes = executeMemorySearchTool({
      currentSessionId: sessionB,
      mode: "read",
      rowIds: [cancelledRow.rowid, legacyStoppedRow.rowid],
      clock,
      timeZone: "Asia/Kolkata",
    }) as { turns: Array<{ userPrompt: string; assistantReply: string; turnStatus: string }> };

    assert.equal(readRes.turns.length, 2);
    for (const turn of readRes.turns) {
      assert.equal(turn.assistantReply.includes("4"), false);
      assert.equal(turn.assistantReply.includes("6"), false);
      assert.match(turn.assistantReply, /No completed answer/i);
    }
  });
});

test("catalog reports truncated=true and totalInWindow when >35 questions exist, while FTS search reaches older chats", () => {
  withTempDb(() => {
    const clock = createFrozenClock("2026-12-04T10:00:00.000Z");
    const currentSession = uuidv4();

    // Seed an older chat 65 days ago (outside 45-day catalog window)
    const oldSession = uuidv4();
    const uOld = saveMessage(
      oldSession,
      "user",
      "Compare Kubernetes Ingress controllers like Traefik and NGINX",
      undefined,
      "2026-09-30T10:00:00.000Z",
      undefined,
      undefined,
      { status: "complete", clock, timeZone: "Asia/Kolkata" }
    );
    saveMessage(
      oldSession,
      "assistant",
      "Traefik excels at automatic Let's Encrypt TLS while NGINX offers battle-tested tuning.",
      undefined,
      "2026-09-30T10:00:05.000Z",
      undefined,
      200,
      { status: "complete", parentUserMessageId: uOld.id, clock, timeZone: "Asia/Kolkata" }
    );

    // Seed 40 recent unique questions within 45 days
    const recentSession = uuidv4();
    for (let i = 1; i <= 40; i++) {
      const ts = new Date(Date.UTC(2026, 11, 1, 0, i, 0)).toISOString();
      const u = saveMessage(
        recentSession,
        "user",
        `Question number ${i} about distributed architecture`,
        undefined,
        ts,
        undefined,
        undefined,
        { status: "complete", clock, timeZone: "Asia/Kolkata" }
      );
      saveMessage(
        recentSession,
        "assistant",
        `Answer number ${i}.`,
        undefined,
        ts,
        undefined,
        50,
        { status: "complete", parentUserMessageId: u.id, clock, timeZone: "Asia/Kolkata" }
      );
    }

    const catalog = executeMemorySearchTool({
      currentSessionId: currentSession,
      mode: "catalog",
      clock,
      timeZone: "Asia/Kolkata",
    }) as { itemCount: number; totalInWindow: number; truncated: boolean };

    assert.equal(catalog.itemCount, 35);
    assert.equal(catalog.totalInWindow, 40);
    assert.equal(catalog.truncated, true);

    // FTS5 mode:"search" reaches the 65-day-old Kubernetes turn outside catalog window
    const ftsRes = executeMemorySearchTool({
      currentSessionId: currentSession,
      mode: "search",
      query: "Traefik Kubernetes",
      clock,
      timeZone: "Asia/Kolkata",
    }) as { turnsCount: number; turns: Array<{ userPrompt: string; assistantReply: string }> };

    assert.equal(ftsRes.turnsCount, 1);
    assert.match(ftsRes.turns[0].userPrompt, /Traefik/);
    assert.match(ftsRes.turns[0].assistantReply, /Let's Encrypt/);
  });
});

test("readTurnsByIdsOrDate falls back to dateYmd when guessed rowIds miss, and attaches answer snapshots", () => {
  withTempDb(() => {
    const clock = createFrozenClock("2026-12-04T04:00:00.000Z");
    seedDemoTimeline(clock, "Asia/Kolkata");

    const readRes = executeMemorySearchTool({
      currentSessionId: "fresh-chat",
      mode: "read",
      rowIds: [999999],
      dateYmd: "2026-11-03",
      clock,
      timeZone: "Asia/Kolkata",
    }) as {
      turnsCount: number;
      turns: Array<{ userPrompt: string; snapshot?: { asOf: string; claims: Array<{ entity: string }> } }>;
    };

    assert.equal(readRes.turnsCount, 1);
    assert.match(readRes.turns[0].userPrompt, /Node\.js LTS/);
    assert.equal(readRes.turns[0].snapshot?.asOf, "2026-11-03");
    assert.ok((readRes.turns[0].snapshot?.claims.length ?? 0) >= 1);
  });
});

test("IST midnight boundary query matches SQLite message stored at 2026-12-03T19:00:00Z on Dec 4 IST", () => {
  withTempDb(() => {
    const clock = createFrozenClock("2026-12-03T19:00:00.000Z"); // 2026-12-04 00:30 AM IST
    const s1 = uuidv4();
    const u = saveMessage(
      s1,
      "user",
      "My name is Ananya and I live in Kochi.",
      undefined,
      "2026-12-03T19:00:00.000Z",
      undefined,
      undefined,
      { status: "complete", clock, timeZone: "Asia/Kolkata" }
    );
    saveMessage(
      s1,
      "assistant",
      "Nice to meet you Ananya!",
      undefined,
      "2026-12-03T19:00:02.000Z",
      undefined,
      100,
      { status: "complete", parentUserMessageId: u.id, clock, timeZone: "Asia/Kolkata" }
    );

    const facts = getAllUserFacts(15);
    assert.equal(facts.find((f) => f.factKey === "name")?.factValue, "Ananya");
    assert.equal(facts.find((f) => f.factKey === "location")?.factValue, "Kochi");

    const istMatches = findCrossChatMemoriesByDates("other-chat", ["2026-12-04"], 4, "Asia/Kolkata");
    assert.equal(istMatches.length, 1);
    assert.equal(istMatches[0].userContent, "My name is Ananya and I live in Kochi.");

    const utcMatches = findCrossChatMemoriesByDates("other-chat", ["2026-12-04"], 4, "UTC");
    assert.equal(utcMatches.length, 0);

    deleteAllSessions();
  });
});

test("extractAnswerClaims pairs structured pricing items with retrieved webSearch URLs", () => {
  const { claims, sourceUrls } = extractAnswerClaims(
    `Here are the CRM tools:\n1. **HubSpot Sales Hub** (Professional): ~$90/seat/month\n2. **Attio** (Plus): ~$35/seat/month`,
    [
      {
        state: "result",
        toolCallId: "tc1",
        toolName: "webSearch",
        args: { query: "CRM pricing" },
        result: {
          results: [
            { title: "HubSpot Pricing", url: "https://hubspot.com/pricing", content: "HubSpot Sales Hub costs $90" },
            { title: "Attio Pricing", url: "https://attio.com/pricing", content: "Attio Plus is $35" },
          ],
        },
      },
    ]
  );

  assert.equal(claims.length, 2);
  assert.equal(claims[0].entity, "HubSpot Sales Hub");
  assert.equal(claims[0].sourceUrl, "https://hubspot.com/pricing");
  assert.equal(claims[1].entity, "Attio");
  assert.equal(claims[1].sourceUrl, "https://attio.com/pricing");
  assert.deepEqual(sourceUrls, ["https://hubspot.com/pricing", "https://attio.com/pricing"]);
});

test("multi-user SQLite isolation keeps user_facts composite PK and sessions separate across tenants", () => {
  withTempDb(() => {
    const clock = createFrozenClock("2026-12-04T12:00:00.000Z");
    const db = getDb();

    // Simulate two separate anonymous cookie users saving colliding factKeys and sessions
    upsertUserFact("name", "Priya", "sess-a", clock.now(), clock, "user-a");
    upsertUserFact("name", "Rohan", "sess-b", clock.now(), clock, "user-b");

    const factsA = getAllUserFacts(15, "user-a");
    const factsB = getAllUserFacts(15, "user-b");
    assert.equal(factsA.find((f) => f.factKey === "name")?.factValue, "Priya");
    assert.equal(factsB.find((f) => f.factKey === "name")?.factValue, "Rohan");

    saveMessage("sess-a", "user", "User A prompt", undefined, clock.now(), undefined, undefined, {
      userId: "user-a",
      clock,
    });
    saveMessage("sess-b", "user", "User B prompt", undefined, clock.now(), undefined, undefined, {
      userId: "user-b",
      clock,
    });

    assert.equal(getAllSessions("user-a").map((s) => s.id).join(","), "sess-a");
    assert.equal(getAllSessions("user-b").map((s) => s.id).join(","), "sess-b");
    assert.equal(getMessagesBySession("sess-a", "user-b").length, 0);
    assert.equal(getMessagesBySession("sess-a", "user-a").length, 1);

    // Deleting sess-a under user-b does not delete user-a's data
    deleteSession("sess-a", "user-b");
    assert.equal(getMessagesBySession("sess-a", "user-a").length, 1);
    deleteSession("sess-a", "user-a");
    assert.equal(getMessagesBySession("sess-a", "user-a").length, 0);

    // Verify PK schema directly
    const schemaRow = db
      .prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='user_facts'`)
      .get() as { sql: string };
    assert.match(schemaRow.sql, /PRIMARY KEY\s*\(\s*userId\s*,\s*factKey\s*\)/i);
  });
});

