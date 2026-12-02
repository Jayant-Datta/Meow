import { createGroq } from "@ai-sdk/groq";
import { openai, createOpenAI } from "@ai-sdk/openai";
import { anthropic, createAnthropic } from "@ai-sdk/anthropic";
import { CoreMessage, streamText, tool } from "ai";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import {
  createSession,
  saveMessage,
  getMessagesBySession,
  findRelevantCrossChatMemories,
  MessageRecord,
  StoredToolInvocation,
} from "@/lib/db";
import { searchWeb } from "@/lib/tavily";
import { createThoughtSignatureGoogleProvider } from "@/lib/google-provider";
import {
  buildTemporalAnchorCalendar,
  detectCrossChatRecallIntent,
  formatAnnotatedUTCTimestamp,
  isValidKey,
  stripThoughts,
} from "@/lib/temporal";

export const maxDuration = 60;

type ProviderId = "groq" | "google" | "openai" | "anthropic";

function resolveModelProvider(params: {
  modelProvider?: string;
  groqApiKey?: string;
  googleApiKey?: string;
  openaiApiKey?: string;
  anthropicApiKey?: string;
}) {
  const { modelProvider, groqApiKey, googleApiKey, openaiApiKey, anthropicApiKey } = params;

  const effectiveGroq = isValidKey(groqApiKey)
    ? groqApiKey
    : isValidKey(process.env.GROQ_API_KEY)
    ? process.env.GROQ_API_KEY
    : undefined;

  const effectiveGoogle = isValidKey(googleApiKey)
    ? googleApiKey
    : isValidKey(process.env.GOOGLE_GENERATIVE_AI_API_KEY)
    ? process.env.GOOGLE_GENERATIVE_AI_API_KEY
    : isValidKey(process.env.GEMINI_API_KEY)
    ? process.env.GEMINI_API_KEY
    : undefined;

  const effectiveOpenAI = isValidKey(openaiApiKey)
    ? openaiApiKey
    : isValidKey(process.env.OPENAI_API_KEY)
    ? process.env.OPENAI_API_KEY
    : undefined;

  const effectiveAnthropic = isValidKey(anthropicApiKey)
    ? anthropicApiKey
    : isValidKey(process.env.ANTHROPIC_API_KEY)
    ? process.env.ANTHROPIC_API_KEY
    : undefined;

  const createSelectedModel = (provider: ProviderId) => {
    if (provider === "groq") {
      if (!effectiveGroq) return null;
      const client = createGroq({ apiKey: effectiveGroq });
      const groqModelId = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
      return { model: client(groqModelId), providerName: "groq" as const };
    }

    if (provider === "google") {
      if (!effectiveGoogle) return null;
      const googleModelId = process.env.GOOGLE_MODEL || "gemini-3.1-flash-lite";
      const client = createThoughtSignatureGoogleProvider(effectiveGoogle, googleModelId);
      return { model: client(googleModelId), providerName: "google" as const };
    }

    if (provider === "anthropic") {
      if (!effectiveAnthropic) return null;
      const client = isValidKey(anthropicApiKey)
        ? createAnthropic({ apiKey: anthropicApiKey })
        : anthropic;
      return { model: client("claude-3-5-sonnet-latest"), providerName: "anthropic" as const };
    }

    if (!effectiveOpenAI) return null;
    const client = isValidKey(openaiApiKey)
      ? createOpenAI({ apiKey: openaiApiKey })
      : openai;
    return { model: client("gpt-4o"), providerName: "openai" as const };
  };

  if (
    modelProvider === "groq" ||
    modelProvider === "google" ||
    modelProvider === "openai" ||
    modelProvider === "anthropic"
  ) {
    const explicit = createSelectedModel(modelProvider);
    if (explicit) return explicit;
  }

  // Auto priority: fastest free-tier options first (Groq -> Gemini Flash-Lite -> OpenAI -> Claude)
  return (
    createSelectedModel("groq") ||
    createSelectedModel("google") ||
    createSelectedModel("openai") ||
    createSelectedModel("anthropic")
  );
}

/**
 * Builds compact CoreMessage[] directly from persisted SQLite messages + current turn.
 * Annotates every user message with its exact ISO + weekday UTC timestamp once,
 * avoiding duplicating history in both systemPrompt and messages.
 */
function buildAnnotatedCoreMessages(
  history: MessageRecord[],
  currentUserContent: string,
  currentUserTimestamp: Date
): CoreMessage[] {
  const core: CoreMessage[] = [];

  for (const msg of history) {
    const cleaned = stripThoughts(msg.content);
    if (!cleaned) continue;

    if (msg.role === "user") {
      core.push({
        role: "user",
        content: `[${formatAnnotatedUTCTimestamp(msg.createdAt)}] ${cleaned}`,
      });
    } else if (msg.role === "assistant") {
      core.push({
        role: "assistant",
        content: cleaned,
      });
    }
  }

  if (currentUserContent.trim()) {
    core.push({
      role: "user",
      content: `[${formatAnnotatedUTCTimestamp(currentUserTimestamp)}] ${currentUserContent.trim()}`,
    });
  }

  return core;
}

function extractReadableErrorMessage(error: unknown): string {
  if (!error) return "An unexpected error occurred.";
  if (typeof error === "string") return error;
  if (error instanceof Error) {
    const anyErr = error as Error & { statusCode?: number };
    const msg = anyErr.message || String(error);
    const status = anyErr.statusCode;

    if (msg.includes("no credits remaining") || msg.includes("insufficient_quota")) {
      return "OpenAI Quota Error: Your OpenAI API account has 0 credits remaining. Switch to Groq or Gemini Flash Lite in Settings (⚙).";
    }
    if (
      status === 429 ||
      msg.toLowerCase().includes("quota exceeded") ||
      msg.toLowerCase().includes("rate limit")
    ) {
      return `Rate Limit / Quota Exceeded: ${msg}`;
    }
    if (
      status === 401 ||
      /\b401\b/.test(msg) ||
      msg.toLowerCase().includes("invalid api key") ||
      msg.toLowerCase().includes("incorrect api key")
    ) {
      return `Authentication Error: ${msg}. Please verify your API key in .env or Settings (⚙).`;
    }
    return msg;
  }
  return String(error);
}

export async function POST(req: Request) {
  const requestStartMs = performance.now();
  try {
    const body = await req.json();
    const {
      messages: incomingMessages = [],
      sessionId: incomingSessionId,
      groqApiKey,
      googleApiKey,
      openaiApiKey,
      anthropicApiKey,
      tavilyApiKey,
      modelProvider,
    } = body;

    // 1. Validate LLM Provider Upfront
    const resolved = resolveModelProvider({
      modelProvider,
      groqApiKey,
      googleApiKey,
      openaiApiKey,
      anthropicApiKey,
    });

    if (!resolved) {
      return new Response(
        JSON.stringify({
          error:
            "No valid LLM API key configured. Add GROQ_API_KEY (free at console.groq.com), GOOGLE_GENERATIVE_AI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY in .env or Settings (⚙).",
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    // 2. Session Resolution & Creation
    const activeSessionId = incomingSessionId || uuidv4();
    createSession(activeSessionId);

    // 3. Extract Latest User Message & Deduplicate Consecutive Retries
    const lastMessage = incomingMessages[incomingMessages.length - 1];
    const userContent = typeof lastMessage?.content === "string" ? lastMessage.content.trim() : "";

    const existingHistory = getMessagesBySession(activeSessionId);
    const lastSaved = existingHistory[existingHistory.length - 1];

    let activeUserTimestamp = new Date();
    let priorHistory = existingHistory;

    if (lastMessage?.role === "user" && userContent) {
      if (lastSaved && lastSaved.role === "user" && lastSaved.content.trim() === userContent) {
        // Retry / reload on a failed turn: reuse existing row instead of duplicating in SQLite
        activeUserTimestamp = new Date(lastSaved.createdAt);
        priorHistory = existingHistory.slice(0, -1);
      } else {
        const saved = saveMessage(activeSessionId, "user", userContent, uuidv4(), activeUserTimestamp);
        activeUserTimestamp = new Date(saved.createdAt);
      }
    }

    const coreMessages = buildAnnotatedCoreMessages(
      priorHistory,
      userContent,
      activeUserTimestamp
    );

    // 4. Compact Dynamic Clock + 14-Day UTC Calendar Reference
    const now = new Date();
    const currentDateTime = now.toLocaleString("en-US", {
      timeZone: "UTC",
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZoneName: "short",
    });
    const anchorCalendar = buildTemporalAnchorCalendar(now);

    // 5. On-demand Cross-Chat Temporal Recall (<2ms SQLite lookup only when user references past dates/chats)
    let crossChatMemoryBlock = "";
    if (userContent) {
      const recallIntent = detectCrossChatRecallIntent(userContent, now);
      if (recallIntent.needsRecall) {
        const matches = findRelevantCrossChatMemories(
          activeSessionId,
          recallIntent.targetDatesYmd,
          recallIntent.keywords,
          4
        );
        if (matches.length > 0) {
          const lines = matches.map((m) => {
            const when = formatAnnotatedUTCTimestamp(m.userCreatedAt);
            const answerPart = m.assistantContent
              ? `\n  Earlier answer: ${stripThoughts(m.assistantContent).slice(0, 450)}`
              : "";
            return `- [Chat: "${m.sessionTitle}" | ${when}]\n  User asked: ${m.userContent}${answerPart}`;
          });
          crossChatMemoryBlock = `\n\nRELEVANT PAST CHATS (CROSS-SESSION MEMORY):\n${lines.join("\n")}`;
        }
      }
    }

    const systemPrompt = `You are a fast, accurate temporal-aware AI search agent with ONE tool: \`webSearch\`.
Current System Date/Time: ${currentDateTime}

14-Day UTC Reference Calendar:
${anchorCalendar}

RULES:
1. TEMPORAL AWARENESS: Every user message starts with its exact timestamp \`[ISO | Weekday, Date UTC]\`. Use the calendar above and any RELEVANT PAST CHATS (if present) to resolve relative dates ("Monday", "last Tuesday", "yesterday") or specific dates ("3 November") accurately—even if discussed in an earlier chat thread.
2. ANSWER FAST & CONCISELY: Start answering immediately—keep responses direct, scannable (bullets or short tables), and avoid unnecessary fluff.
3. SMART WEB SEARCH:
   - Skip \`webSearch\` for timeless facts (e.g. "How many days in a week") or pure history recall ("What did I ask on 3 November?" when not asking if it changed).
   - Use \`webSearch\` when checking live facts, pricing, news, or verifying whether an earlier answer is still true today.
   - Default to \`searchDepth: "basic"\` (fast). Use \`"advanced"\` only if \`"basic"\` misses exact pricing or changelog details.
   - Do ONE search pass (issue parallel \`webSearch\` calls if checking multiple items like 5 CRMs), then immediately give your final answer with clickable Markdown links \`[Title](url)\`.
   - Never fabricate results; if \`webSearch\` returns an error, report it honestly.${crossChatMemoryBlock}`;

    // 5. Define Single Tool: webSearch (fast `basic` default, maxResults: 3)
    const webSearchTool = tool({
      description:
        "Search the live web via Tavily. Default to searchDepth='basic' for fast lookups; use 'advanced' only if deeper pricing/changelog detail is needed.",
      parameters: z.object({
        query: z
          .string()
          .describe("Focused search query. Include entity + month/year for recent changes."),
        searchDepth: z
          .enum(["basic", "advanced"])
          .default("basic")
          .describe("Use 'basic' for speed; 'advanced' only when 'basic' lacks specifics."),
        topic: z
          .enum(["general", "news"])
          .default("general")
          .describe("Use 'news' for recent launches/announcements; 'general' for pricing/docs."),
        days: z
          .number()
          .int()
          .min(1)
          .max(365)
          .optional()
          .describe("Optional lookback window in days (used only when topic='news')."),
      }),
      execute: async ({ query, searchDepth, topic, days }) => {
        const searchResult = await searchWeb(
          query,
          { searchDepth, topic, days, maxResults: 3 },
          tavilyApiKey
        );
        return {
          query: searchResult.query,
          searchDepth: searchResult.searchDepth,
          topic: searchResult.topic,
          answer: searchResult.answer,
          error: searchResult.error,
          results: searchResult.results.map((r) => ({
            title: r.title,
            url: r.url,
            content: r.content,
            publishedDate: r.publishedDate,
          })),
        };
      },
    });

    // 6. Stream Response (maxSteps: 3, maxRetries: 1 for fast failure/failover)
    const result = streamText({
      model: resolved.model,
      system: systemPrompt,
      messages: coreMessages,
      tools: {
        webSearch: webSearchTool,
      },
      maxSteps: 3,
      maxRetries: 1,
      onFinish: async ({ text, steps }) => {
        try {
          const toolInvocations: StoredToolInvocation[] = [];
          for (const step of steps || []) {
            const resultsByCallId = new Map(
              (step.toolResults || []).map((tr) => [tr.toolCallId, tr.result])
            );
            for (const tc of step.toolCalls || []) {
              toolInvocations.push({
                state: "result",
                toolCallId: tc.toolCallId,
                toolName: tc.toolName,
                args: (tc.args || {}) as Record<string, unknown>,
                result: resultsByCallId.get(tc.toolCallId),
              });
            }
          }

          if (text || toolInvocations.length > 0) {
            const latencyMs = Math.round(performance.now() - requestStartMs);
            saveMessage(
              activeSessionId,
              "assistant",
              text || "",
              uuidv4(),
              new Date(),
              toolInvocations,
              latencyMs
            );
          }
        } catch (dbError) {
          console.error("Failed to save assistant response in SQLite:", dbError);
        }
      },
    });

    return result.toDataStreamResponse({
      headers: {
        "x-session-id": activeSessionId,
        "x-model-provider": resolved.providerName,
      },
      getErrorMessage: extractReadableErrorMessage,
    });
  } catch (error: unknown) {
    const message = extractReadableErrorMessage(error);
    console.error("Chat API Route Error:", message);
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
