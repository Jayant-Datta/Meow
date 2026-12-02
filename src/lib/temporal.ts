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
