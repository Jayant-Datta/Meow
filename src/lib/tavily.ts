import { Clock, systemClock } from "./temporal/clock";
import { isValidKey } from "./temporal/calendar";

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
  startDate?: string;
  endDate?: string;
  timeRange?: "day" | "week" | "month" | "year";
  maxResults?: number;
  compact?: boolean;
  includeAnswer?: boolean;
  disableDateRelaxFallback?: boolean;
}

export interface SearchResult {
  query: string;
  searchDepth: "basic" | "advanced";
  topic: "general" | "news";
  results: SearchResultItem[];
  answer?: string;
  error?: string;
  cached?: boolean;
  startDate?: string;
  dateFilterRelaxed?: boolean;
}

const TAVILY_SEARCH_URL = "https://api.tavily.com/search";
const CACHE_TTL_MS = 5 * 60 * 1000;
const STANDARD_SNIPPET_CHARS = 550;
const COMPACT_SNIPPET_CHARS = 300;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const searchCache = new Map<string, { expiresAt: number; data: SearchResult }>();

function getCacheKey(query: string, opts: SearchOptions): string {
  return JSON.stringify({
    q: query.trim().toLowerCase(),
    d: opts.searchDepth ?? "basic",
    t: opts.topic ?? "general",
    days: opts.days ?? null,
    sd: opts.startDate ?? null,
    ed: opts.endDate ?? null,
    tr: opts.timeRange ?? null,
    m: opts.maxResults ?? 3,
    c: Boolean(opts.compact),
    a: Boolean(opts.includeAnswer),
  });
}

interface TavilyApiResponse {
  answer?: string;
  results?: Array<{
    title?: string;
    url?: string;
    content?: string;
    published_date?: string;
    publishedDate?: string;
    score?: number;
  }>;
}

async function callTavilyRestApi(
  apiKey: string,
  query: string,
  params: {
    searchDepth: "basic" | "advanced";
    topic: "general" | "news";
    maxResults: number;
    includeAnswer: boolean;
    days?: number;
    startDate?: string;
    endDate?: string;
    timeRange?: "day" | "week" | "month" | "year";
  },
  fetchFn: typeof fetch
): Promise<TavilyApiResponse> {
  const payload: Record<string, unknown> = {
    api_key: apiKey,
    query,
    search_depth: params.searchDepth,
    topic: params.topic,
    max_results: params.maxResults,
    include_answer: params.includeAnswer,
  };

  if (params.startDate && ISO_DATE_RE.test(params.startDate)) {
    payload.start_date = params.startDate;
  }
  if (params.endDate && ISO_DATE_RE.test(params.endDate)) {
    payload.end_date = params.endDate;
  }
  if (params.timeRange) {
    payload.time_range = params.timeRange;
  }
  if (params.topic === "news" && params.days) {
    payload.days = params.days;
  }

  const resp = await fetchFn(TAVILY_SEARCH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => resp.statusText);
    throw new Error(`HTTP ${resp.status}: ${errText.slice(0, 200)}`);
  }

  return (await resp.json()) as TavilyApiResponse;
}

/**
 * Executes a live web search via Tavily REST API (`/search`).
 * Supports `start_date`, `end_date`, `time_range`, `days`, compact snippet sizing
 * (cutting Groq 8K TPM load by ~60%), and a 5-minute TTL cache.
 */
export async function searchWeb(
  query: string,
  options: SearchOptions = {},
  apiKeyOverride?: string,
  deps: { clock?: Clock; fetchFn?: typeof fetch } = {}
): Promise<SearchResult> {
  const clock = deps.clock ?? systemClock;
  const fetchFn = deps.fetchFn ?? fetch;

  const searchDepth = options.searchDepth ?? "basic";
  const topic = options.topic ?? "general";
  const maxResults = options.maxResults ?? 3;
  const compact = Boolean(options.compact);
  const includeAnswer = Boolean(options.includeAnswer);
  const maxSnippetChars = compact ? COMPACT_SNIPPET_CHARS : STANDARD_SNIPPET_CHARS;
  const startDate =
    options.startDate && ISO_DATE_RE.test(options.startDate.trim())
      ? options.startDate.trim()
      : undefined;
  const endDate =
    options.endDate && ISO_DATE_RE.test(options.endDate.trim()) ? options.endDate.trim() : undefined;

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

  const cacheKey = getCacheKey(query, {
    searchDepth,
    topic,
    days: options.days,
    startDate,
    endDate,
    timeRange: options.timeRange,
    maxResults,
    compact,
    includeAnswer,
  });
  const nowMs = clock.now().getTime();
  const cachedEntry = searchCache.get(cacheKey);
  if (cachedEntry && cachedEntry.expiresAt > nowMs) {
    return { ...cachedEntry.data, cached: true };
  }

  try {
    let dateFilterRelaxed = false;
    let response = await callTavilyRestApi(
      rawKey,
      query,
      {
        searchDepth,
        topic,
        maxResults,
        includeAnswer,
        days: options.days,
        startDate,
        endDate,
        timeRange: options.timeRange,
      },
      fetchFn
    );

    // Undated SaaS pricing/docs pages sometimes get excluded by strict start_date; relax once on 0 hits
    if (
      startDate &&
      (!response.results || response.results.length === 0) &&
      !options.disableDateRelaxFallback
    ) {
      dateFilterRelaxed = true;
      response = await callTavilyRestApi(
        rawKey,
        query,
        {
          searchDepth,
          topic,
          maxResults,
          includeAnswer,
          days: options.days,
          endDate,
          timeRange: options.timeRange,
        },
        fetchFn
      );
    }

    const results: SearchResultItem[] = (response.results || []).map((r) => {
      const published = r.publishedDate || r.published_date || undefined;
      return {
        title: r.title || "Untitled",
        url: r.url || "",
        content: (r.content || "").slice(0, maxSnippetChars),
        ...(published ? { publishedDate: published } : {}),
        ...(compact ? {} : { score: r.score ?? 1.0 }),
      };
    });

    const payload: SearchResult = {
      query,
      searchDepth,
      topic,
      results,
      ...(includeAnswer && response.answer ? { answer: response.answer } : {}),
      ...(startDate ? { startDate } : {}),
      ...(dateFilterRelaxed ? { dateFilterRelaxed: true } : {}),
    };

    searchCache.set(cacheKey, { expiresAt: nowMs + CACHE_TTL_MS, data: payload });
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

export function clearTavilySearchCache(): void {
  searchCache.clear();
}
