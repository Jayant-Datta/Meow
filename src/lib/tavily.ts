import { tavily } from "@tavily/core";
import { isValidKey } from "@/lib/temporal";

export interface SearchResultItem {
  title: string;
  url: string;
  content: string;
  publishedDate?: string;
  score?: number;
}

export interface SearchOptions {
  searchDepth?: "basic" | "advanced";
  topic?: "general" | "news";
  days?: number;
  maxResults?: number;
}

export interface SearchResult {
  query: string;
  searchDepth: "basic" | "advanced";
  topic: "general" | "news";
  results: SearchResultItem[];
  answer?: string;
  error?: string;
  cached?: boolean;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_SNIPPET_CHARS = 600;
const searchCache = new Map<string, { expiresAt: number; data: SearchResult }>();

function getCacheKey(query: string, opts: SearchOptions): string {
  return JSON.stringify({
    q: query.trim().toLowerCase(),
    d: opts.searchDepth ?? "basic",
    t: opts.topic ?? "general",
    days: opts.days ?? null,
    m: opts.maxResults ?? 3,
  });
}

/**
 * Executes a fast web search via Tavily API (`@tavily/core`).
 * Defaults to `basic` depth and `maxResults: 3` with trimmed snippets
 * and a 5-minute in-memory cache to minimize latency and token overhead.
 */
export async function searchWeb(
  query: string,
  options: SearchOptions = {},
  apiKeyOverride?: string
): Promise<SearchResult> {
  const searchDepth = options.searchDepth ?? "basic";
  const topic = options.topic ?? "general";
  const maxResults = options.maxResults ?? 3;
  const rawKey = isValidKey(apiKeyOverride)
    ? apiKeyOverride
    : isValidKey(process.env.TAVILY_API_KEY)
    ? process.env.TAVILY_API_KEY
    : undefined;

  if (!rawKey) {
    return {
      query,
      searchDepth,
      topic,
      results: [],
      error:
        "TAVILY_API_KEY is not configured. Add TAVILY_API_KEY to .env or enter it in the UI Settings modal.",
    };
  }

  const cacheKey = getCacheKey(query, { searchDepth, topic, days: options.days, maxResults });
  const cachedEntry = searchCache.get(cacheKey);
  if (cachedEntry && cachedEntry.expiresAt > Date.now()) {
    return { ...cachedEntry.data, cached: true };
  }

  try {
    const client = tavily({ apiKey: rawKey });
    const response = await client.search(query, {
      searchDepth,
      topic,
      ...(topic === "news" && options.days ? { days: options.days } : {}),
      maxResults,
      includeAnswer: true,
    });

    const results: SearchResultItem[] = (response.results || []).map((r) => ({
      title: r.title || "Untitled",
      url: r.url || "",
      content: (r.content || "").slice(0, MAX_SNIPPET_CHARS),
      publishedDate: r.publishedDate || undefined,
      score: r.score ?? 1.0,
    }));

    const payload: SearchResult = {
      query,
      searchDepth,
      topic,
      results,
      answer: response.answer,
    };

    searchCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data: payload });
    if (searchCache.size > 100) {
      const oldestKey = searchCache.keys().next().value;
      if (oldestKey) searchCache.delete(oldestKey);
    }

    return payload;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[Tavily Error]", message);
    return {
      query,
      searchDepth,
      topic,
      results: [],
      error: `Tavily web search failed: ${message}`,
    };
  }
}
