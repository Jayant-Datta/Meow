import { createGroq } from "@ai-sdk/groq";
import { openai, createOpenAI } from "@ai-sdk/openai";
import { anthropic, createAnthropic } from "@ai-sdk/anthropic";
import { isValidKey } from "../temporal/calendar";
import { createThoughtSignatureGoogleProvider } from "../google-provider";
import { ModelProvider, ModelResolveParams, ProviderId, ResolvedModel } from "../ports";

export class AiModelProvider implements ModelProvider {
  resolveModels(params: ModelResolveParams): {
    primary: ResolvedModel | null;
    fallback: ResolvedModel | null;
  } {
    const {
      modelProvider,
      groqApiKey,
      googleApiKey,
      openaiApiKey,
      anthropicApiKey,
      preferHighQuota = false,
    } = params;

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

    const createSelectedModel = (provider: ProviderId): ResolvedModel | null => {
      if (provider === "groq") {
        if (!effectiveGroq) return null;
        const client = createGroq({ apiKey: effectiveGroq });
        const modelId = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
        return {
          model: client(modelId),
          providerId: "groq",
          modelId,
          isTokenConstrained: true,
        };
      }

      if (provider === "google") {
        if (!effectiveGoogle) return null;
        const modelId = process.env.GOOGLE_MODEL || "gemini-3.5-flash-lite";
        const client = createThoughtSignatureGoogleProvider(effectiveGoogle, modelId);
        return {
          model: client(modelId),
          providerId: "google",
          modelId,
          isTokenConstrained: false,
        };
      }

      if (provider === "anthropic") {
        if (!effectiveAnthropic) return null;
        const client = isValidKey(anthropicApiKey)
          ? createAnthropic({ apiKey: anthropicApiKey })
          : anthropic;
        const modelId = "claude-3-5-sonnet-latest";
        return {
          model: client(modelId),
          providerId: "anthropic",
          modelId,
          isTokenConstrained: false,
        };
      }

      if (!effectiveOpenAI) return null;
      const client = isValidKey(openaiApiKey)
        ? createOpenAI({ apiKey: openaiApiKey })
        : openai;
      const modelId = "gpt-4o";
      return {
        model: client(modelId),
        providerId: "openai",
        modelId,
        isTokenConstrained: false,
      };
    };

    // Respect explicit user overrides without silent swaps
    if (
      modelProvider === "groq" ||
      modelProvider === "google" ||
      modelProvider === "openai" ||
      modelProvider === "anthropic"
    ) {
      return {
        primary: createSelectedModel(modelProvider),
        fallback: null,
      };
    }

    // Hybrid Auto Mode:
    // - Lightweight turns prefer Groq (~1-1.8s) with Google as automatic Step-1 failover
    // - Multi-entity/delta verification turns or large payloads route straight to Gemini
    const order: ProviderId[] = preferHighQuota
      ? ["google", "groq", "openai", "anthropic"]
      : ["groq", "google", "openai", "anthropic"];

    const candidates: ResolvedModel[] = [];
    for (const id of order) {
      const m = createSelectedModel(id);
      if (m) candidates.push(m);
    }

    return {
      primary: candidates[0] ?? null,
      fallback: candidates[1] ?? null,
    };
  }

  classifyError(error: unknown): string {
    if (!error) return "An unexpected error occurred.";
    if (typeof error === "string") return error;

    if (error instanceof Error) {
      const anyErr = error as Error & { statusCode?: number };
      const msg = anyErr.message || String(error);
      const lower = msg.toLowerCase();
      const status = anyErr.statusCode;

      if (msg.includes("no credits remaining") || msg.includes("insufficient_quota")) {
        return "OpenAI Quota Error: Your OpenAI API account has 0 credits remaining. Switch to Auto or Gemini in Settings (⚙).";
      }
      if (status === 429 || lower.includes("quota exceeded") || lower.includes("rate limit")) {
        const retryMatch = msg.match(/try again in\s+([\d.]+s)/i);
        const waitHint = retryMatch ? ` Retry in ~${retryMatch[1]} or switch to Auto / Gemini.` : "";
        return `Rate Limit / Quota Exceeded: ${msg}${waitHint}`;
      }
      if (
        status === 401 ||
        /\b401\b/.test(msg) ||
        lower.includes("invalid api key") ||
        lower.includes("incorrect api key")
      ) {
        return `Authentication Error: ${msg}. Please verify your API key in .env or Settings (⚙).`;
      }
      if (lower.includes("abort")) {
        return "Request cancelled.";
      }
      return msg;
    }

    return String(error);
  }
}

