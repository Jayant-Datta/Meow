import { format, formatDistanceToNow, subDays } from "date-fns";

/**
 * Checks whether an API key value is real vs an empty/example placeholder.
 */
export function isValidKey(value?: string | null): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("your_") || trimmed.endsWith("_here")) return false;
  return true;
}

/**
 * Formats a Date into ISO-8601 UTC timestamp string.
 */
export function formatUTCTimestamp(date: Date | string | number): string {
  return new Date(date).toISOString();
}

/**
 * Formats a Date with both ISO timestamp and explicit UTC weekday/date
 * so LLMs never miscalculate weekdays from raw ISO strings.
 */
export function formatAnnotatedUTCTimestamp(date: Date | string | number): string {
  const d = new Date(date);
  const iso = d.toISOString();
  const utcDateStr = d.toLocaleString("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${iso} | ${utcDateStr} UTC`;
}

/**
 * Human-readable formatted string with UTC date and time.
 */
export function formatFullDateTime(date: Date | string | number): string {
  const d = new Date(date);
  return format(d, "EEEE, MMMM d, yyyy 'at' HH:mm:ss 'UTC'");
}

/**
 * Formats relative distance from current system time.
 */
export function formatRelativeTime(date: Date | string | number): string {
  const d = new Date(date);
  return formatDistanceToNow(d, { addSuffix: true });
}

/**
 * Builds an explicit 14-day UTC reference calendar relative to `now`
 * so relative expressions ("Monday", "last Tuesday", "yesterday") map
 * deterministically to exact YYYY-MM-DD dates.
 */
export function buildTemporalAnchorCalendar(now: Date = new Date()): string {
  const lines: string[] = [];
  for (let offset = 0; offset <= 13; offset++) {
    const d = subDays(now, offset);
    const utcYmd = d.toISOString().slice(0, 10);
    const weekday = d.toLocaleString("en-US", {
      timeZone: "UTC",
      weekday: "long",
    });
    const label =
      offset === 0
        ? "Today"
        : offset === 1
        ? "Yesterday"
        : `${offset} days ago`;
    lines.push(`- ${label}: ${weekday}, ${utcYmd}`);
  }
  return lines.join("\n");
}

/**
 * Strips internal <thought>...</thought> blocks from stored messages
 * before hydrating them into the chronological timeline context.
 */
export function stripThoughts(rawContent: string): string {
  return rawContent.replace(/<thought>[\s\S]*?<\/thought>/g, "").trim();
}

/**
 * Context prefix for prompt hydration.
 * Example: "[2026-11-24T17:54:01.000Z | Tuesday, Nov 24, 2026, 17:54 UTC] User: ..."
 */
export function formatTimestampedContextLine(
  role: string,
  content: string,
  createdAt: Date | string | number
): string {
  const annotated = formatAnnotatedUTCTimestamp(createdAt);
  const capitalizedRole = role.charAt(0).toUpperCase() + role.slice(1);
  const cleanedContent = stripThoughts(content);
  return `[${annotated}] ${capitalizedRole}: ${cleanedContent}`;
}

/**
 * Parses <thought>...</thought> blocks from LLM streaming/finished content.
 */
export function extractThoughts(rawContent: string): {
  thoughts: string[];
  cleanContent: string;
  isThinking: boolean;
} {
  const thoughtRegex = /<thought>([\s\S]*?)(?:<\/thought>|$)/g;
  const thoughts: string[] = [];
  let match;

  while ((match = thoughtRegex.exec(rawContent)) !== null) {
    if (match[1] && match[1].trim()) {
      thoughts.push(match[1].trim());
    }
  }

  let cleanContent = rawContent.replace(/<thought>[\s\S]*?<\/thought>/g, "").trim();

  const isThinking =
    rawContent.includes("<thought>") &&
    (!rawContent.includes("</thought>") ||
      rawContent.lastIndexOf("<thought>") > rawContent.lastIndexOf("</thought>"));

  if (isThinking) {
    const lastThoughtIndex = rawContent.lastIndexOf("<thought>");
    cleanContent = rawContent
      .substring(0, lastThoughtIndex)
      .replace(/<thought>[\s\S]*?<\/thought>/g, "")
      .trim();
  }

  return { thoughts, cleanContent, isThinking };
}

const WEEKDAY_MAP: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const MONTH_MAP: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

const RECALL_STOPWORDS = new Set([
  "what", "when", "where", "which", "who", "how", "did", "does", "have", "has", "had",
  "was", "were", "are", "is", "the", "and", "for", "that", "this", "with", "from",
  "about", "into", "your", "you", "our", "ask", "asked", "say", "said", "told",
  "tell", "discussed", "discuss", "talk", "talked", "shortlist", "shortlisted",
  "last", "this", "past", "previous", "earlier", "before", "since", "then", "still",
  "correct", "today", "yesterday", "anything", "any", "changed", "change", "updated",
  "update", "updates", "pricing", "price", "prices", "something", "big", "shipped",
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "jan", "january", "feb", "february", "mar", "march", "apr", "april", "may",
  "jun", "june", "jul", "july", "aug", "august", "sep", "sept", "september",
  "oct", "october", "nov", "november", "dec", "december",
]);

export interface CrossChatRecallIntent {
  needsRecall: boolean;
  targetDatesYmd: string[];
  keywords: string[];
}

/**
 * Zero-LLM <1ms detector determining whether a user prompt references past chats/dates.
 * Normal queries return `needsRecall: false` so 0 extra SQLite queries or tokens occur.
 */
export function detectCrossChatRecallIntent(
  query: string,
  now: Date = new Date()
): CrossChatRecallIntent {
  const lower = query.toLowerCase();

  const hasRecallPhrase =
    /\b(did i ask|what did (i|we)|we shortlisted|i asked|you (said|told|answered)|earlier chat|last time|remember when|still correct|since (then|monday|tuesday|wednesday|thursday|friday|saturday|sunday|last))\b/i.test(
      lower
    );

  const weekdayMatch = lower.match(
    /\b(last\s+|on\s+|since\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i
  );
  const explicitDateMatch =
    lower.match(
      /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i
    ) ||
    lower.match(
      /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?\b/i
    );
  const hasYesterday = /\byesterday\b/i.test(lower);

  if (!hasRecallPhrase && !weekdayMatch && !explicitDateMatch && !hasYesterday) {
    return { needsRecall: false, targetDatesYmd: [], keywords: [] };
  }

  const targetDates = new Set<string>();

  if (hasYesterday) {
    targetDates.add(subDays(now, 1).toISOString().slice(0, 10));
  }

  if (weekdayMatch) {
    const targetDay = WEEKDAY_MAP[weekdayMatch[2].toLowerCase()];
    const todayDay = now.getUTCDay();
    let diff = (todayDay - targetDay + 7) % 7;
    if (diff === 0) diff = 7;
    const recent = subDays(now, diff);
    targetDates.add(recent.toISOString().slice(0, 10));
    if (weekdayMatch[1]?.toLowerCase().includes("last")) {
      targetDates.add(subDays(recent, 7).toISOString().slice(0, 10));
    }
  }

  if (explicitDateMatch) {
    const firstIsNum = /^\d+$/.test(explicitDateMatch[1]);
    const day = parseInt(firstIsNum ? explicitDateMatch[1] : explicitDateMatch[2], 10);
    const monthStr = (firstIsNum ? explicitDateMatch[2] : explicitDateMatch[1]).toLowerCase();
    const monthIdx = MONTH_MAP[monthStr];
    if (monthIdx !== undefined && day >= 1 && day <= 31) {
      let year = now.getUTCFullYear();
      let candidate = new Date(Date.UTC(year, monthIdx, day, 12, 0, 0));
      if (candidate.getTime() > now.getTime() + 86_400_000) {
        year -= 1;
        candidate = new Date(Date.UTC(year, monthIdx, day, 12, 0, 0));
      }
      targetDates.add(candidate.toISOString().slice(0, 10));
    }
  }

  const keywords = Array.from(
    new Set(
      lower
        .replace(/[^a-z0-9\s-]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !RECALL_STOPWORDS.has(w))
    )
  ).slice(0, 4);

  return {
    needsRecall: true,
    targetDatesYmd: Array.from(targetDates),
    keywords,
  };
}
