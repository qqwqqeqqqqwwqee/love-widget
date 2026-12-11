import assert from 'node:assert/strict';
import test from 'node:test';
import { anniversary, dateFields, elapsed, startFromDate, startFromDuration } from '../src/time.mjs';

const now = Date.UTC(2025, 2, 1, 12);

test('a date with no time starts at midnight in the calendar zone', () => {
  const start = startFromDate('2024-02-29', '', 'Europe/Moscow', now);
  assert.equal(start, Date.UTC(2024, 1, 28, 21));
  assert.deepEqual(dateFields(start, 'Europe/Moscow'), { date: '2024-02-29', time: '00:00' });
});

test('invalid calendar dates and future starts are rejected', () => {
  for (const [date, time] of [['2025-02-29', ''], ['2025-03-02', ''], ['2025-03-01', '12:01']]) {
    assert.throws(() => startFromDate(date, time, 'UTC', now), RangeError);
  }
});

test('a time that is skipped by DST cannot be entered as a start', () => {
  assert.throws(() => startFromDate('2024-03-10', '02:10', 'America/New_York', now), RangeError);
  assert.equal(startFromDate('2024-11-03', '01:30', 'America/New_York', now), Date.UTC(2024, 10, 3, 5, 30));
});

test('duration gives an exact start and continues counting from that instant', () => {
  const start = startFromDuration({ days: '5', hours: '3', minutes: '2' }, now);
  assert.equal(start, now - 442_920_000);
  const later = elapsed(start, now + 62_000, 'UTC');
  assert.deepEqual([later.totalDays, later.dayHours, later.dayMinutes, later.seconds], [5, 3, 3, 2]);
});

test('empty, negative and out-of-range durations are rejected', () => {
  for (const durations of [['', '', ''], ['-1', '', ''], ['5', '24', ''], ['1.5', '', ''], ['1', '', '60']]) {
    const [days, hours, minutes] = durations;
    assert.throws(() => startFromDuration({ days, hours, minutes }, now), RangeError);
  }
});

test('a full month from January 31 ends on the last day of February', () => {
  const duration = elapsed(Date.UTC(2024, 0, 31, 12), Date.UTC(2024, 2, 1, 12), 'UTC');
  assert.deepEqual([duration.years, duration.months, duration.days, duration.hours], [0, 1, 1, 0]);
});

test('one calendar day can be 23 real hours across the spring DST change', () => {
  const duration = elapsed(Date.UTC(2024, 2, 9, 17), Date.UTC(2024, 2, 10, 16), 'America/New_York');
  assert.deepEqual([duration.days, duration.hours, duration.totalDays, duration.dayHours], [1, 0, 0, 23]);
});

test('a skipped local date cannot leave the calendar clock with negative hours', () => {
  const start = Date.UTC(2011, 11, 29, 22, 30);
  const duration = elapsed(start, start + 86_399_999, 'Pacific/Apia');
  assert.deepEqual([duration.days, duration.hours, duration.minutes, duration.seconds], [0, 23, 59, 59]);
});

test('a backwards clock never displays negative time', () => {
  const duration = elapsed(now, now - 2000, 'UTC');
  assert.ok(Object.values(duration).every(value => value === 0));
});

test('calendar seconds follow the wall-clock anniversary after a sub-minute offset change', () => {
  const start = Date.UTC(1971, 11, 11, 12, 44, 30);
  const anniversaryInstant = Date.UTC(2025, 11, 11, 12);
  const duration = elapsed(start, anniversaryInstant, 'Africa/Monrovia');
  assert.deepEqual([duration.years, duration.hours, duration.minutes, duration.calendarSeconds], [54, 0, 0, 0]);
  assert.equal(duration.seconds, 30);
});

test('an anniversary on February 29 falls on February 28 outside leap years', () => {
  const start = Date.UTC(2024, 1, 29);
  const upcoming = anniversary(start, Date.UTC(2025, 0, 1), 'UTC');
  assert.equal(upcoming.next, Date.UTC(2025, 1, 28));
  assert.equal(upcoming.daysUntil, 58);
  assert.ok(upcoming.progress > 0.8 && upcoming.progress < 0.9);
  assert.equal(anniversary(start, Date.UTC(2025, 1, 28, 12), 'UTC').today, true);
  assert.equal(anniversary(start, Date.UTC(2025, 2, 1), 'UTC').next, Date.UTC(2026, 1, 28));
});

test('an anniversary moved by a calendar skip is displayed on its actual date', () => {
  const start = Date.UTC(2010, 11, 30, 22, 30);
  const next = anniversary(start, Date.UTC(2011, 11, 30, 22), 'Pacific/Apia');
  assert.deepEqual([next.next, next.daysUntil, next.today], [Date.UTC(2011, 11, 30, 22, 30), 0, true]);
});

test('a midnight DST jump keeps the remaining clock and countdown nonnegative', () => {
  const zone = 'America/Nuuk';
  const start = startFromDate('2025-03-28', '23:30', zone, Date.UTC(2026, 11, 1));
  const current = startFromDate('2026-03-29', '00:05', zone, Date.UTC(2026, 11, 1));
  const duration = elapsed(start, current, zone);
  assert.deepEqual([duration.hours, duration.minutes], [23, 35]);
  const next = anniversary(start, current, zone);
  assert.deepEqual(dateFields(next.next, zone), { date: '2026-03-29', time: '00:30' });
  assert.equal(next.daysUntil, 0);
});
