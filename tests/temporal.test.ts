import test from "node:test";
import assert from "node:assert/strict";
import { createFrozenClock } from "../src/lib/temporal/clock";
import {
  buildTemporalAnchorCalendar,
  DEFAULT_TIMEZONE,
  formatAnnotatedTimestamp,
  getUtcRangeForLocalDate,
  getYmdInTimeZone,
  resolveTimeZone,
  shiftCalendarYmd,
} from "../src/lib/temporal/calendar";
import { detectExactDateRecallIntent } from "../src/lib/temporal/intent";

test("resolveTimeZone handles valid IANA zones and falls back cleanly to UTC", () => {
  assert.deepEqual(resolveTimeZone("Asia/Kolkata"), {
    timeZone: "Asia/Kolkata",
    usedFallback: false,
  });
  assert.deepEqual(resolveTimeZone(undefined), {
    timeZone: DEFAULT_TIMEZONE,
    usedFallback: true,
  });
  assert.deepEqual(resolveTimeZone("Mars/Olympus_Mons"), {
    timeZone: DEFAULT_TIMEZONE,
    usedFallback: true,
  });
});

test("00:30 IST (2026-12-03T19:00:00Z): 'yesterday' resolves to 2026-12-03 in IST, not 2026-12-02 UTC", () => {
  // 2026-12-03T19:00:00.000Z === 2026-12-04 00:30:00 IST
  const clock = createFrozenClock("2026-12-03T19:00:00.000Z");
  const now = clock.now();

  assert.equal(getYmdInTimeZone(now, "Asia/Kolkata"), "2026-12-04");
  assert.equal(getYmdInTimeZone(now, "UTC"), "2026-12-03");

  const istResult = detectExactDateRecallIntent("What did I ask yesterday?", now, "Asia/Kolkata");
  assert.equal(istResult.needsDatePush, true);
  assert.deepEqual(istResult.targetDatesYmd, ["2026-12-03"]);

  const utcResult = detectExactDateRecallIntent("What did I ask yesterday?", now, "UTC");
  assert.deepEqual(utcResult.targetDatesYmd, ["2026-12-02"]);
});

test("'last Tuesday' resolves strictly before today in user timezone", () => {
  // Today IS Tuesday Dec 1, 2026 in IST -> strictly before today is Nov 24
  const onTuesday = createFrozenClock("2026-12-01T04:00:00.000Z").now();
  const resOnTue = detectExactDateRecallIntent(
    "Last Tuesday I asked you about Postgres hosting.",
    onTuesday,
    "Asia/Kolkata"
  );
  assert.deepEqual(resOnTue.targetDatesYmd, ["2026-11-24"]);

  // Today IS Friday Dec 4, 2026 in IST -> most recent Tuesday strictly before today is Dec 1
  const onFriday = createFrozenClock("2026-12-04T04:00:00.000Z").now();
  const resOnFri = detectExactDateRecallIntent(
    "Last Tuesday I asked you about Postgres hosting.",
    onFriday,
    "Asia/Kolkata"
  );
  assert.deepEqual(resOnFri.targetDatesYmd, ["2026-12-01"]);

  // Same Friday, asking "On Monday we shortlisted 5 CRMs" -> Nov 30
  const resMonday = detectExactDateRecallIntent(
    "On Monday we shortlisted 5 CRM tools.",
    onFriday,
    "Asia/Kolkata"
  );
  assert.deepEqual(resMonday.targetDatesYmd, ["2026-11-30"]);
});

test("'3 November' resolves in current year when before/on today and previous year when after today", () => {
  const dec4 = createFrozenClock("2026-12-04T04:00:00.000Z").now();
  const afterNov = detectExactDateRecallIntent("What did I ask you on 3 November?", dec4, "Asia/Kolkata");
  assert.deepEqual(afterNov.targetDatesYmd, ["2026-11-03"]);

  const jun15 = createFrozenClock("2026-06-15T04:00:00.000Z").now();
  const beforeNov = detectExactDateRecallIntent("What did I ask you on 3 November?", jun15, "Asia/Kolkata");
  assert.deepEqual(beforeNov.targetDatesYmd, ["2025-11-03"]);
});

test("getUtcRangeForLocalDate maps IST midnight cleanly to exact UTC bounds", () => {
  const { startIso, endIso } = getUtcRangeForLocalDate("2026-12-04", "Asia/Kolkata");
  assert.equal(startIso, "2026-12-03T18:30:00.000Z");
  assert.equal(endIso, "2026-12-04T18:29:59.999Z");
});

test("anchor calendar and formatted timestamps reflect user timezone instead of UTC", () => {
  const now = createFrozenClock("2026-12-03T19:00:00.000Z").now(); // Dec 4 00:30 IST
  const cal = buildTemporalAnchorCalendar(now, "Asia/Kolkata");
  assert.match(cal, /^- Today: Friday, 2026-12-04/m);
  assert.match(cal, /^- Yesterday: Thursday, 2026-12-03/m);
  assert.equal(shiftCalendarYmd("2026-12-01", -1), "2026-11-30");

  const annotated = formatAnnotatedTimestamp("2026-12-04T04:20:00.000Z", "Asia/Kolkata");
  assert.match(annotated, /^2026-12-04 \| Friday, Dec 4, 2026, 09:50/);
  assert.equal(annotated.includes("UTC"), false);
});

