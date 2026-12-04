import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createFrozenClock } from "../src/lib/temporal/clock";
import { resetDbConnection } from "../src/lib/db/sqlite";
import { clearTavilySearchCache, searchWeb } from "../src/lib/tavily";
import { SqliteMemoryStore } from "../src/lib/adapters/sqlite-memory-store";
import { TavilySearchProvider } from "../src/lib/adapters/tavily-search-provider";
import { AiModelProvider } from "../src/lib/adapters/ai-model-provider";
import type { LanguageModelV1 } from "ai";
import {
  buildAgentSystemPrompt,
  buildAnnotatedCoreMessages,
  COMPACT_GROQ_HISTORY_BUDGET,
  executeChatTurnStream,
  prepareChatTurn,
  shouldPreferHighQuotaModel,
} from "../src/lib/agent/orchestrator";
import { ModelProvider, ResolvedModel } from "../src/lib/ports";
import { resolveTenantFromRequest } from "../src/lib/tenant";
import { checkRateLimit, resetRateLimits } from "../src/lib/rate-limit";

function streamFromChunks(chunks: Array<Record<string, unknown>>) {
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(c);
      controller.close();
    },
  });
}

function makeMockLanguageModel(
  provider: string,
  modelId: string,
  doStream: LanguageModelV1["doStream"]
): LanguageModelV1 {
  return {
    specificationVersion: "v1",
    provider,
    modelId,
    defaultObjectGenerationMode: undefined,
    doGenerate: async () => {
      throw new Error("doGenerate not used in streaming tests");
    },
    doStream,
  };
}

test("searchWeb passes start_date to Tavily REST API and auto-relaxes if 0 results", async () => {
  clearTavilySearchCache();
  const clock = createFrozenClock("2026-12-04T05:00:00.000Z");
  const seenPayloads: Array<Record<string, unknown>> = [];

  const mockFetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
    seenPayloads.push(body);

    // Return 0 hits when start_date is set to verify relax fallback
    if (body.start_date) {
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    }
    return new Response(
      JSON.stringify({
        results: [
          {
            title: "Attio Pricing Page",
            url: "https://attio.com/pricing",
            content: "X".repeat(500),
            score: 0.99,
          },
        ],
      }),
      { status: 200 }
    );
  }) as typeof fetch;

  const res = await searchWeb(
    "Attio CRM pricing 2026",
    { startDate: "2026-11-30", compact: true, searchDepth: "basic", topic: "general" },
    "tvly-test-key",
    { clock, fetchFn: mockFetch }
  );

  assert.equal(seenPayloads.length, 2);
  assert.equal(seenPayloads[0].start_date, "2026-11-30");
  assert.equal(seenPayloads[1].start_date, undefined);
  assert.equal(res.dateFilterRelaxed, true);
  assert.equal(res.results.length, 1);
  // Compact Groq diet: <= 300 chars and score omitted
  assert.equal(res.results[0].content.length, 300);
  assert.equal(res.results[0].score, undefined);
});

test("prepareChatTurn keeps untrusted memory out of systemPrompt and deduplicates retries/regenerates", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "temporal-orch-test-"));
  const prevPath = process.env.SQLITE_DB_PATH;
  process.env.SQLITE_DB_PATH = path.join(tmpDir, "test.sqlite");
  resetDbConnection();

  try {
    const clock = createFrozenClock("2026-12-04T04:00:00.000Z");
    const memoryStore = new SqliteMemoryStore(clock);
    const deps = {
      clock,
      memoryStore,
      searchProvider: new TavilySearchProvider(clock),
      modelProvider: new AiModelProvider(),
    };

    // Seed an earlier chat with a snapshot
    const prior = prepareChatTurn(
      {
        sessionId: "past-session",
        timeZone: "Asia/Kolkata",
        messages: [{ role: "user", content: "My name is Vikram. What is Neon pricing?" }],
      },
      deps
    );
    memoryStore.saveAssistantMessage({
      id: "ast-1",
      sessionId: "past-session",
      parentUserMessageId: prior.activeUserMessageId,
      content: "- **Neon**: Launch tier is $19/month",
      createdAt: clock.now(),
      timeZone: "Asia/Kolkata",
    });

    // Current session asks about yesterday / Monday
    const sessionId = "active-session";
    const turn1 = prepareChatTurn(
      {
        sessionId,
        timeZone: "Asia/Kolkata",
        messages: [{ role: "user", content: "What did I ask today and is Neon still $19?" }],
      },
      deps
    );

    assert.equal(turn1.timeZone, "Asia/Kolkata");
    // Untrusted user facts must NOT sit inside systemPrompt
    assert.equal(turn1.systemPrompt.includes("Vikram"), false);
    assert.match(turn1.untrustedContext, /<untrusted_historical_data>/);
    assert.match(turn1.untrustedContext, /Vikram/);

    const core = buildAnnotatedCoreMessages(
      turn1.priorHistory,
      turn1.userContent,
      turn1.activeUserTimestamp,
      turn1.timeZone,
      turn1.untrustedContext
    );
    const lastCore = core[core.length - 1];
    assert.equal(lastCore.role, "user");
    assert.match(String(lastCore.content), /<untrusted_historical_data>/);

    // Retry same prompt -> must NOT duplicate user row
    const retryTurn = prepareChatTurn(
      {
        sessionId,
        timeZone: "Asia/Kolkata",
        messages: [{ role: "user", content: "What did I ask today and is Neon still $19?" }],
      },
      deps
    );
    assert.equal(retryTurn.activeUserMessageId, turn1.activeUserMessageId);
    assert.equal(memoryStore.getMessagesBySession(sessionId).length, 1);

    // Complete assistant answer, then simulate "Regenerate" (`reload()` sends same user prompt again)
    memoryStore.saveAssistantMessage({
      id: "ast-2",
      sessionId,
      parentUserMessageId: turn1.activeUserMessageId,
      content: "Verified.",
      createdAt: clock.now(),
      timeZone: "Asia/Kolkata",
    });
    const regenTurn = prepareChatTurn(
      {
        sessionId,
        timeZone: "Asia/Kolkata",
        messages: [{ role: "user", content: "What did I ask today and is Neon still $19?" }],
      },
      deps
    );
    assert.equal(regenTurn.activeUserMessageId, turn1.activeUserMessageId);
    const allMsgs = memoryStore.getMessagesBySession(sessionId);
    assert.equal(allMsgs.filter((m) => m.role === "user").length, 1);
  } finally {
    resetDbConnection();
    if (prevPath === undefined) delete process.env.SQLITE_DB_PATH;
    else process.env.SQLITE_DB_PATH = prevPath;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("buildAgentSystemPrompt includes all safety, timezone, truncation, and formatting rules", () => {
  const prompt = buildAgentSystemPrompt({
    now: createFrozenClock("2026-12-04T04:00:00.000Z").now(),
    timeZone: "Asia/Kolkata",
    usedTimezoneFallback: false,
  });

  assert.match(prompt, /Asia\/Kolkata/);
  assert.match(prompt, /truncated: true/);
  assert.match(prompt, /startDate/);
  assert.match(prompt, /<br>/);
  assert.match(prompt, /rowId/);
});

test("shouldPreferHighQuotaModel routes heavy 5-CRM delta prompts to Gemini while keeping simple prompts fast on Groq", () => {
  assert.equal(
    shouldPreferHighQuotaModel({
      userContent: "On Monday we shortlisted 5 CRM tools. Has any of them changed pricing since?",
      hasDatePush: true,
      priorHistoryChars: 0,
      crossChatMemoryChars: 600,
    }),
    true
  );

  assert.equal(
    shouldPreferHighQuotaModel({
      userContent: "Hi, I'm Priya and I prefer short answers.",
      hasDatePush: false,
      priorHistoryChars: 0,
      crossChatMemoryChars: 0,
    }),
    false
  );
});

test("executeChatTurnStream seamlessly fails over Groq -> Gemini on Step-1 429 before headers commit", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "temporal-stream-failover-"));
  const prevPath = process.env.SQLITE_DB_PATH;
  process.env.SQLITE_DB_PATH = path.join(tmpDir, "test.sqlite");
  resetDbConnection();

  try {
    const clock = createFrozenClock("2026-12-04T04:00:00.000Z");
    const memoryStore = new SqliteMemoryStore(clock);

    const groqPrimary: ResolvedModel = {
      providerId: "groq",
      modelId: "openai/gpt-oss-120b",
      isTokenConstrained: true,
      model: makeMockLanguageModel("groq", "openai/gpt-oss-120b", async () => {
        const err = new Error(
          "Rate limit reached for TPM: Limit 8000, Used 6000, Requested 3000. Please try again in 20s."
        );
        (err as Error & { statusCode: number }).statusCode = 429;
        throw err;
      }),
    };

    const geminiFallback: ResolvedModel = {
      providerId: "google",
      modelId: "gemini-3.5-flash-lite",
      isTokenConstrained: false,
      model: makeMockLanguageModel("google", "gemini-3.5-flash-lite", async () => ({
        rawCall: { rawPrompt: null, rawSettings: {} },
        stream: streamFromChunks([
          { type: "text-delta", textDelta: "Recovered via Gemini!" },
          { type: "finish", finishReason: "stop", usage: { promptTokens: 20, completionTokens: 10 } },
        ]) as never,
      })),
    };

    const fakeModelProvider: ModelProvider = {
      resolveModels: () => ({ primary: groqPrimary, fallback: geminiFallback }),
      classifyError: (e) => new AiModelProvider().classifyError(e),
    };

    const resp = await executeChatTurnStream({
      input: {
        sessionId: "failover-sess",
        timeZone: "Asia/Kolkata",
        messages: [{ role: "user", content: "Hello" }],
      },
      abortSignal: new AbortController().signal,
      deps: {
        clock,
        memoryStore,
        searchProvider: new TavilySearchProvider(clock),
        modelProvider: fakeModelProvider,
      },
    });

    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get("x-model-provider"), "google");
    assert.equal(resp.headers.get("x-timezone"), "Asia/Kolkata");
    const body = await resp.text();
    assert.match(body, /Recovered via Gemini!/);

    const msgs = memoryStore.getMessagesBySession("failover-sess");
    assert.equal(msgs.length, 2);
    assert.equal(msgs[0].status, "complete");
    assert.equal(msgs[1].parentUserMessageId, msgs[0].id);
  } finally {
    resetDbConnection();
    if (prevPath === undefined) delete process.env.SQLITE_DB_PATH;
    else process.env.SQLITE_DB_PATH = prevPath;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("executeChatTurnStream catches Step-2 error after tool call without switching providers and marks turn 'error'", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "temporal-stream-step2err-"));
  const prevPath = process.env.SQLITE_DB_PATH;
  process.env.SQLITE_DB_PATH = path.join(tmpDir, "test.sqlite");
  resetDbConnection();

  try {
    const clock = createFrozenClock("2026-12-04T04:00:00.000Z");
    const memoryStore = new SqliteMemoryStore(clock);
    let stepCalls = 0;
    let fallbackInvoked = false;

    const groqPrimary: ResolvedModel = {
      providerId: "groq",
      modelId: "openai/gpt-oss-120b",
      isTokenConstrained: true,
      model: makeMockLanguageModel("groq", "openai/gpt-oss-120b", async () => {
        stepCalls += 1;
        if (stepCalls === 1) {
          return {
            rawCall: { rawPrompt: null, rawSettings: {} },
            stream: streamFromChunks([
              {
                type: "tool-call",
                toolCallType: "function",
                toolCallId: "call_1",
                toolName: "webSearch",
                args: JSON.stringify({ query: "Postgres hosting pricing", searchDepth: "basic", topic: "general" }),
              },
              { type: "finish", finishReason: "tool-calls", usage: { promptTokens: 50, completionTokens: 20 } },
            ]) as never,
          };
        }
        const err = new Error("Rate limit reached for TPM: Limit 8000. Please try again in 15s.");
        (err as Error & { statusCode: number }).statusCode = 429;
        throw err;
      }),
    };

    const unusedFallback: ResolvedModel = {
      providerId: "google",
      modelId: "gemini-3.5-flash-lite",
      isTokenConstrained: false,
      model: makeMockLanguageModel("google", "gemini-3.5-flash-lite", async () => {
        fallbackInvoked = true;
        throw new Error("Should not swap provider mid-stream after tool calls");
      }),
    };

    const mockSearchProvider = {
      searchWeb: async () => ({
        query: "Postgres hosting pricing",
        searchDepth: "basic" as const,
        topic: "general" as const,
        results: [{ title: "Neon", url: "https://neon.tech", content: "Neon pricing" }],
      }),
    };

    const fakeModelProvider: ModelProvider = {
      resolveModels: () => ({ primary: groqPrimary, fallback: null }),
      classifyError: (e) => new AiModelProvider().classifyError(e),
    };

    assert.ok(unusedFallback);

    const resp = await executeChatTurnStream({
      input: {
        sessionId: "step2-err-sess",
        modelProvider: "groq",
        timeZone: "Asia/Kolkata",
        messages: [{ role: "user", content: "Compare top 3 Postgres hosts" }],
      },
      abortSignal: new AbortController().signal,
      deps: {
        clock,
        memoryStore,
        searchProvider: mockSearchProvider,
        modelProvider: fakeModelProvider,
      },
    });

    const streamBody = await resp.text();
    assert.equal(fallbackInvoked, false);
    assert.match(streamBody, /^3:.*Rate Limit \/ Quota Exceeded/m);

    const msgs = memoryStore.getMessagesBySession("step2-err-sess");
    assert.equal(msgs.length, 1);
    assert.equal(msgs[0].role, "user");
    assert.equal(msgs[0].status, "error");
  } finally {
    resetDbConnection();
    if (prevPath === undefined) delete process.env.SQLITE_DB_PATH;
    else process.env.SQLITE_DB_PATH = prevPath;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("buildAnnotatedCoreMessages excludes cancelled Stop turns so subsequent follow-ups never answer them", () => {
  const core = buildAnnotatedCoreMessages(
    [
      {
        id: "u1",
        sessionId: "s1",
        role: "user",
        content: "Write a detailed 15-paragraph history of TCP/IP.",
        createdAt: "2026-12-04T06:54:45.000Z",
        status: "cancelled",
      },
      {
        id: "u-orphan",
        sessionId: "s1",
        role: "user",
        content: "Unfinished legacy prompt without reply",
        createdAt: "2026-12-04T06:54:50.000Z",
        status: "complete",
      },
    ],
    "What is 5 + 5?",
    new Date("2026-12-04T06:54:56.000Z"),
    "Asia/Kolkata"
  );

  assert.equal(core.length, 1);
  assert.match(String(core[0].content), /What is 5 \+ 5\?/);
  assert.equal(String(core[0].content).includes("TCP/IP"), false);
  assert.equal(String(core[0].content).includes("legacy prompt"), false);
});

test("COMPACT_GROQ_HISTORY_BUDGET preserves Turn 2 Postgres hosting across 5 prior turns at Turn 6", () => {
  const turns = [
    ["Hi, I'm Priya...", "Hi Priya!"],
    ["I'm evaluating Postgres hosting providers...", "Supabase $25/mo, Railway $5/mo, Neon $12/mo." + " detail".repeat(80)],
    ["What's a good way to back up Postgres?", "Use pg_dump and WAL archiving." + " extra".repeat(80)],
    ["Remind me my name?", "Your name is Priya and you prefer short answers."],
    ["Write a 200-word DNS explanation.", "DNS resolves names to IP addresses." + " word".repeat(90)],
  ];

  const history = turns.flatMap(([u, a], idx) => [
    {
      id: `u${idx}`,
      sessionId: "s1",
      role: "user" as const,
      content: u,
      createdAt: `2026-12-04T06:3${idx}:00.000Z`,
      status: "complete" as const,
    },
    {
      id: `a${idx}`,
      sessionId: "s1",
      role: "assistant" as const,
      content: a,
      createdAt: `2026-12-04T06:3${idx}:05.000Z`,
      status: "complete" as const,
    },
  ]);

  const core = buildAnnotatedCoreMessages(
    history,
    "Ok. Now answer the Postgres hosting question again, but briefly.",
    new Date("2026-12-04T06:40:00.000Z"),
    "Asia/Kolkata",
    undefined,
    COMPACT_GROQ_HISTORY_BUDGET
  );

  const joined = core.map((m) => String(m.content)).join("\n");
  assert.match(joined, /evaluating Postgres hosting/);
  assert.match(joined, /Supabase \$25\/mo/);
});

test("executeChatTurnStream synthesizes Step-2 Groq 429 onto Gemini fallback in Auto mode before any text streams", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "temporal-stream-step2-synth-"));
  const prevPath = process.env.SQLITE_DB_PATH;
  process.env.SQLITE_DB_PATH = path.join(tmpDir, "test.sqlite");
  resetDbConnection();

  try {
    const clock = createFrozenClock("2026-12-04T07:08:35.000Z");
    const memoryStore = new SqliteMemoryStore(clock);
    let groqCalls = 0;
    let searchCalls = 0;

    const groqPrimary: ResolvedModel = {
      providerId: "groq",
      modelId: "openai/gpt-oss-120b",
      isTokenConstrained: true,
      model: makeMockLanguageModel("groq", "openai/gpt-oss-120b", async () => {
        groqCalls += 1;
        if (groqCalls === 1) {
          return {
            rawCall: { rawPrompt: null, rawSettings: {} },
            stream: streamFromChunks([
              {
                type: "tool-call",
                toolCallType: "function",
                toolCallId: "py_call_1",
                toolName: "webSearch",
                args: JSON.stringify({ query: "latest stable Python release 2026", searchDepth: "basic", topic: "general" }),
              },
              { type: "finish", finishReason: "tool-calls", usage: { promptTokens: 50, completionTokens: 20 } },
            ]) as never,
          };
        }
        const err = new Error("Rate limit reached for TPM: Limit 8000, Used 7256, Requested 2430. Please try again in 12.6s.");
        (err as Error & { statusCode: number }).statusCode = 429;
        throw err;
      }),
    };

    let sawGatheredToolObs = false;
    const geminiFallback: ResolvedModel = {
      providerId: "google",
      modelId: "gemini-3.5-flash-lite",
      isTokenConstrained: false,
      model: makeMockLanguageModel("google", "gemini-3.5-flash-lite", async (opts) => {
        const serialized = JSON.stringify(opts.prompt);
        sawGatheredToolObs = serialized.includes("<gathered_tool_results>") && serialized.includes("Python 3.14.8");
        return {
          rawCall: { rawPrompt: null, rawSettings: {} },
          stream: streamFromChunks([
            { type: "text-delta", textDelta: "The latest stable Python release is **Python 3.14.8**." },
            { type: "finish", finishReason: "stop", usage: { promptTokens: 120, completionTokens: 20 } },
          ]) as never,
        };
      }),
    };

    const mockSearchProvider = {
      searchWeb: async () => {
        searchCalls += 1;
        return {
          query: "latest stable Python release 2026",
          searchDepth: "basic" as const,
          topic: "general" as const,
          results: [{ title: "Python Releases", url: "https://python.org/downloads", content: "Latest stable is Python 3.14.8" }],
        };
      },
    };

    const fakeModelProvider: ModelProvider = {
      resolveModels: () => ({ primary: groqPrimary, fallback: geminiFallback }),
      classifyError: (e) => new AiModelProvider().classifyError(e),
    };

    const resp = await executeChatTurnStream({
      input: {
        sessionId: "step2-synth-sess",
        modelProvider: "auto",
        timeZone: "Asia/Kolkata",
        messages: [{ role: "user", content: "What is the current latest stable release of Python right now?" }],
      },
      abortSignal: new AbortController().signal,
      deps: {
        clock,
        memoryStore,
        searchProvider: mockSearchProvider,
        modelProvider: fakeModelProvider,
      },
    });

    const streamBody = await resp.text();
    assert.equal(searchCalls, 1);
    assert.equal(sawGatheredToolObs, true);
    assert.equal(/^3:/m.test(streamBody), false);
    assert.match(streamBody, /Python 3\.14\.8/);

    const msgs = memoryStore.getMessagesBySession("step2-synth-sess");
    assert.equal(msgs.length, 2);
    assert.equal(msgs[0].status, "complete");
    assert.equal(msgs[1].role, "assistant");
    assert.equal(msgs[1].parentUserMessageId, msgs[0].id);
    assert.equal(msgs[1].toolInvocations?.length, 1);
  } finally {
    resetDbConnection();
    if (prevPath === undefined) delete process.env.SQLITE_DB_PATH;
    else process.env.SQLITE_DB_PATH = prevPath;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("AiModelProvider supports Auto Hybrid (with legacy groq coercion) and explicit Gemini routing", () => {
  const provider = new AiModelProvider();

  const autoRoute = provider.resolveModels({
    modelProvider: "auto",
    groqApiKey: "gsk_test",
    googleApiKey: "AIza_test",
  });
  assert.equal(autoRoute.primary?.providerId, "groq");
  assert.equal(autoRoute.fallback?.providerId, "google");

  // Legacy 'groq' override coerces cleanly into Auto Hybrid instead of locking on 8K TPM
  const legacyGroqRoute = provider.resolveModels({
    modelProvider: "groq",
    groqApiKey: "gsk_test",
    googleApiKey: "AIza_test",
  });
  assert.equal(legacyGroqRoute.primary?.providerId, "groq");
  assert.equal(legacyGroqRoute.fallback?.providerId, "google");

  const geminiRoute = provider.resolveModels({
    modelProvider: "google",
    groqApiKey: "gsk_test",
    googleApiKey: "AIza_test",
  });
  assert.equal(geminiRoute.primary?.providerId, "google");
  assert.equal(geminiRoute.fallback, null);
});

test("resolveTenantFromRequest and checkRateLimit isolate anonymous browser tenants cleanly", () => {
  const firstReq = new Request("https://meow.example.com/api/chat");
  const firstTenant = resolveTenantFromRequest(firstReq);
  assert.equal(firstTenant.isNewCookie, true);
  assert.match(firstTenant.setCookieHeader || "", /^meow_uid=/);
  assert.match(firstTenant.setCookieHeader || "", /HttpOnly/);
  assert.match(firstTenant.setCookieHeader || "", /Secure/);

  const secondReq = new Request("http://localhost:3000/api/chat", {
    headers: { cookie: `meow_uid=${firstTenant.userId}` },
  });
  const secondTenant = resolveTenantFromRequest(secondReq);
  assert.equal(secondTenant.isNewCookie, false);
  assert.equal(secondTenant.userId, firstTenant.userId);

  resetRateLimits();
  assert.equal(checkRateLimit("tenant-1", { limit: 2, windowMs: 60_000, nowMs: 1000 }).allowed, true);
  assert.equal(checkRateLimit("tenant-1", { limit: 2, windowMs: 60_000, nowMs: 2000 }).allowed, true);
  const blocked = checkRateLimit("tenant-1", { limit: 2, windowMs: 60_000, nowMs: 3000 });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 50);
  // Different tenant stays unaffected
  assert.equal(checkRateLimit("tenant-2", { limit: 2, windowMs: 60_000, nowMs: 3000 }).allowed, true);
  resetRateLimits();
});
