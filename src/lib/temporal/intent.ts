import {
  DEFAULT_TIMEZONE,
  getWeekdayInTimeZone,
  getYmdInTimeZone,
  resolveTimeZone,
  shiftCalendarYmd,
} from "./calendar";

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

export interface ExactDateRecallIntent {
  needsDatePush: boolean;
  targetDatesYmd: string[];
  timeZone: string;
}

/**
 * Zero-LLM <0.5ms fast-path detector that resolves explicit calendar dates or relative
 * weekdays ("3 November", "last Tuesday", "yesterday") in the user's IANA timezone.
 *
 * Explicit semantics for weekday references ("Monday", "last Tuesday", "since Monday"):
 * - Always resolves to the **most recent occurrence of that weekday strictly before today**
 *   in the user's timezone (`diff = (todayDay - targetDay + 7) % 7 || 7`).
 *   For example, on Tuesday 2026-12-01, "last Tuesday" is 2026-11-24;
 *   on Friday 2026-12-04, "last Tuesday" is 2026-12-01.
 *
 * Explicit semantics for month/day references ("3 November", "Nov 3"):
 * - Uses today's local calendar year if that YYYY-MM-DD is on or before `todayYmd`;
 *   otherwise resolves to the previous year (`year - 1`).
 */
export function detectExactDateRecallIntent(
  query: string,
  now: Date,
  timeZone: string = DEFAULT_TIMEZONE
): ExactDateRecallIntent {
  const resolvedTz = resolveTimeZone(timeZone).timeZone;
  const lower = query.toLowerCase();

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

  if (!weekdayMatch && !explicitDateMatch && !hasYesterday) {
    return { needsDatePush: false, targetDatesYmd: [], timeZone: resolvedTz };
  }

  const todayYmd = getYmdInTimeZone(now, resolvedTz);
  const targetDates = new Set<string>();

  if (hasYesterday) {
    targetDates.add(shiftCalendarYmd(todayYmd, -1));
  }

  if (weekdayMatch) {
    const targetDay = WEEKDAY_MAP[weekdayMatch[2].toLowerCase()];
    const todayDay = getWeekdayInTimeZone(now, resolvedTz);
    // Most recent <weekday> strictly before today (diff is in 1..7)
    let diff = (todayDay - targetDay + 7) % 7;
    if (diff === 0) diff = 7;
    targetDates.add(shiftCalendarYmd(todayYmd, -diff));
  }

  if (explicitDateMatch) {
    const firstIsNum = /^\d+$/.test(explicitDateMatch[1]);
    const day = parseInt(firstIsNum ? explicitDateMatch[1] : explicitDateMatch[2], 10);
    const monthStr = (firstIsNum ? explicitDateMatch[2] : explicitDateMatch[1]).toLowerCase();
    const monthIdx = MONTH_MAP[monthStr];
    if (monthIdx !== undefined && day >= 1 && day <= 31) {
      let year = Number(todayYmd.slice(0, 4));
      let candidateYmd = `${String(year).padStart(4, "0")}-${String(monthIdx + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      if (candidateYmd > todayYmd) {
        year -= 1;
        candidateYmd = `${String(year).padStart(4, "0")}-${String(monthIdx + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      }
      // Verify the calendar day didn't overflow (e.g. Feb 30)
      const check = new Date(`${candidateYmd}T12:00:00.000Z`);
      if (check.getUTCFullYear() === year && check.getUTCMonth() === monthIdx && check.getUTCDate() === day) {
        targetDates.add(candidateYmd);
      }
    }
  }

  return {
    needsDatePush: targetDates.size > 0,
    targetDatesYmd: Array.from(targetDates),
    timeZone: resolvedTz,
  };
}
