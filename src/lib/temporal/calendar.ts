import { formatDistanceToNow } from "date-fns";

export const DEFAULT_TIMEZONE = "UTC";

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export interface ResolvedTimeZone {
  timeZone: string;
  usedFallback: boolean;
}

/**
 * Validates an IANA timezone identifier (e.g. "Asia/Kolkata").
 * Falls back explicitly to DEFAULT_TIMEZONE ("UTC") when omitted or invalid.
 */
export function resolveTimeZone(candidate?: string | null): ResolvedTimeZone {
  const trimmed = candidate?.trim();
  if (!trimmed) {
    return { timeZone: DEFAULT_TIMEZONE, usedFallback: true };
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    return { timeZone: trimmed, usedFallback: false };
  } catch {
    return { timeZone: DEFAULT_TIMEZONE, usedFallback: true };
  }
}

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

function getDatePartsInTimeZone(date: Date, timeZone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekdayIdx: number;
} {
  const resolvedTz = resolveTimeZone(timeZone).timeZone;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: resolvedTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(date);
  const byType = new Map(parts.map((p) => [p.type, p.value]));
  const year = Number(byType.get("year") || 1970);
  const month = Number(byType.get("month") || 1);
  const day = Number(byType.get("day") || 1);
  const hour = Number(byType.get("hour") || 0) % 24;
  const minute = Number(byType.get("minute") || 0);
  const second = Number(byType.get("second") || 0);
  const weekdayShort = byType.get("weekday") || "Thu";
  const weekdayIdx = WEEKDAY_INDEX[weekdayShort] ?? new Date(Date.UTC(year, month - 1, day)).getUTCDay();

  return { year, month, day, hour, minute, second, weekdayIdx };
}

/**
 * Returns YYYY-MM-DD calendar date of `date` in the specified IANA timezone.
 */
export function getYmdInTimeZone(date: Date | string | number, timeZone: string = DEFAULT_TIMEZONE): string {
  const { year, month, day } = getDatePartsInTimeZone(new Date(date), timeZone);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Returns compact YYYY-MM-DD HH:MM local timestamp in the specified IANA timezone.
 */
export function getYmdHmInTimeZone(date: Date | string | number, timeZone: string = DEFAULT_TIMEZONE): string {
  const { year, month, day, hour, minute } = getDatePartsInTimeZone(new Date(date), timeZone);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")} ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * Returns 0..6 weekday (Sunday=0) for `date` in the specified IANA timezone.
 */
export function getWeekdayInTimeZone(date: Date | string | number, timeZone: string = DEFAULT_TIMEZONE): number {
  return getDatePartsInTimeZone(new Date(date), timeZone).weekdayIdx;
}

/**
 * Pure Gregorian calendar date shift (`deltaDays` < 0 moves backward, > 0 forward).
 * Safe across all timezones and DST transitions.
 */
export function shiftCalendarYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return shifted.toISOString().slice(0, 10);
}

/**
 * Computes weekday name ("Monday", ...) for a pure YYYY-MM-DD calendar date.
 */
export function getWeekdayNameForYmd(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dayIdx = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
  return WEEKDAY_NAMES[dayIdx];
}

function localWallMidnightToUtc(ymd: string, timeZone: string): Date {
  const resolvedTz = resolveTimeZone(timeZone).timeZone;
  if (resolvedTz === "UTC") {
    return new Date(`${ymd}T00:00:00.000Z`);
  }
  const [y, m, d] = ymd.split("-").map(Number);
  const targetWallMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0);

  let guessMs = targetWallMs;
  for (let i = 0; i < 2; i++) {
    const p = getDatePartsInTimeZone(new Date(guessMs), resolvedTz);
    const observedWallMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
    guessMs += targetWallMs - observedWallMs;
  }
  return new Date(guessMs);
}

/**
 * Converts a user-local YYYY-MM-DD calendar date in `timeZone` into an exact inclusive
 * `[startIso, endIso]` UTC range suitable for SQLite `idx_messages_created` index scans.
 */
export function getUtcRangeForLocalDate(
  ymd: string,
  timeZone: string = DEFAULT_TIMEZONE
): { startIso: string; endIso: string } {
  const start = localWallMidnightToUtc(ymd, timeZone);
  const nextYmd = shiftCalendarYmd(ymd, 1);
  const nextStart = localWallMidnightToUtc(nextYmd, timeZone);
  return {
    startIso: start.toISOString(),
    endIso: new Date(nextStart.getTime() - 1).toISOString(),
  };
}

/**
 * Formats a Date in the user's IANA timezone with explicit weekday + local date/time
 * so both prompts and answers report dates in the user's timezone instead of leaking UTC.
 */
export function formatAnnotatedTimestamp(
  date: Date | string | number,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  const d = new Date(date);
  const resolvedTz = resolveTimeZone(timeZone).timeZone;
  const localStr = d.toLocaleString("en-US", {
    timeZone: resolvedTz,
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZoneName: "short",
  });
  return `${getYmdInTimeZone(d, resolvedTz)} | ${localStr}`;
}

/**
 * Backwards-compatible UTC formatter preserved for existing callers.
 */
export function formatAnnotatedUTCTimestamp(date: Date | string | number): string {
  return formatAnnotatedTimestamp(date, "UTC");
}

/**
 * Human-readable formatted current clock string in user's timezone.
 */
export function formatFullDateTime(
  date: Date | string | number,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  const d = new Date(date);
  const resolvedTz = resolveTimeZone(timeZone).timeZone;
  return d.toLocaleString("en-US", {
    timeZone: resolvedTz,
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  });
}

/**
 * Formats relative distance from current system time (relative to `now` if injected).
 */
export function formatRelativeTime(date: Date | string | number): string {
  return formatDistanceToNow(new Date(date), { addSuffix: true });
}

/**
 * Builds a 14-day reference calendar in the user's timezone relative to injected `now`.
 */
export function buildTemporalAnchorCalendar(
  now: Date,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  const resolvedTz = resolveTimeZone(timeZone).timeZone;
  const todayYmd = getYmdInTimeZone(now, resolvedTz);
  const yesterdayYmd = shiftCalendarYmd(todayYmd, -1);

  const week1: string[] = [];
  for (let offset = 2; offset <= 7; offset++) {
    const ymd = shiftCalendarYmd(todayYmd, -offset);
    week1.push(`${getWeekdayNameForYmd(ymd).slice(0, 3)} ${ymd}`);
  }
  const week2: string[] = [];
  for (let offset = 8; offset <= 13; offset++) {
    const ymd = shiftCalendarYmd(todayYmd, -offset);
    week2.push(`${getWeekdayNameForYmd(ymd).slice(0, 3)} ${ymd}`);
  }

  return [
    `- Today: ${getWeekdayNameForYmd(todayYmd)}, ${todayYmd}`,
    `- Yesterday: ${getWeekdayNameForYmd(yesterdayYmd)}, ${yesterdayYmd}`,
    `- Prior 2d–7d: ${week1.join(", ")}`,
    `- Prior 8d–13d: ${week2.join(", ")}`,
  ].join("\n");
}

/**
 * Strips internal <thought>...</thought> blocks from stored messages.
 */
export function stripThoughts(rawContent: string): string {
  return rawContent.replace(/<thought>[\s\S]*?<\/thought>/g, "").trim();
}

export function formatTimestampedContextLine(
  role: string,
  content: string,
  createdAt: Date | string | number,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  const annotated = formatAnnotatedTimestamp(createdAt, timeZone);
  const capitalizedRole = role.charAt(0).toUpperCase() + role.slice(1);
  return `[${annotated}] ${capitalizedRole}: ${stripThoughts(content)}`;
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
