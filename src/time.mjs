const DAY = 86_400_000;
const MIN_YEAR = 1900;
const MAX_YEAR = 9998;
const formatters = new Map();

function partsAt(instant, zone) {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, calendar: 'gregory', numberingSystem: 'latn', hourCycle: 'h23',
      year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    if (formatters.size >= 16) formatters.clear();
    formatters.set(zone, formatter);
  }
  const parts = {};
  for (const { type, value } of formatter.formatToParts(instant)) {
    if (type !== 'literal') parts[type] = Number(value);
  }
  return parts;
}

function wallMillis({ year, month, day, hour = 0, minute = 0, second = 0 }) {
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

function lastDay(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function inZone(parts, zone, exact = false) {
  const wall = wallMillis(parts);
  if (zone === 'UTC') return wall;

  // The offsets on either side of a clock change reveal both possible instants.
  const candidates = new Set();
  for (const offset of [-DAY, 0, DAY]) {
    const probe = wall + offset;
    candidates.add(wall - (wallMillis(partsAt(probe, zone)) - probe));
  }
  let shifted = null;
  for (const instant of [...candidates].sort((a, b) => a - b)) {
    const shown = wallMillis(partsAt(instant, zone));
    if (shown === wall) return instant;
    if (shown > wall && shifted === null) shifted = instant;
  }
  if (!exact && shifted !== null) return shifted;
  throw new RangeError('В этот день часы переводились. Выбери другое время.');
}

export function startFromDate(date, time, zone, now = Date.now()) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new RangeError('Выбери дату, когда вы стали вместе.');
  const [year, month, day] = match.slice(1).map(Number);
  if (year < MIN_YEAR || year > MAX_YEAR || month < 1 || month > 12 || day < 1 || day > lastDay(year, month)) {
    throw new RangeError('Проверь дату: такого дня нет в календаре.');
  }
  const clock = /^(\d{2}):(\d{2})$/.exec(time || '00:00');
  if (!clock || Number(clock[1]) > 23 || Number(clock[2]) > 59) {
    throw new RangeError('Проверь время начала.');
  }
  const instant = inZone({ year, month, day, hour: Number(clock[1]), minute: Number(clock[2]) }, zone, true);
  if (instant > now) throw new RangeError('Дата и время начала не могут быть в будущем.');
  return instant;
}

export function startFromDuration({ days, hours, minutes }, now = Date.now()) {
  const fields = [days, hours, minutes].map(value => String(value ?? '').trim());
  if (!fields.some(Boolean)) throw new RangeError('Заполни хотя бы одно поле длительности.');
  if (fields.some(value => value !== '' && !/^\d+$/.test(value))) {
    throw new RangeError('Введи целые числа от нуля.');
  }
  const [dayCount, hourCount, minuteCount] = fields.map(Number);
  if (hourCount > 23 || minuteCount > 59) throw new RangeError('Часы — от 0 до 23, минуты — от 0 до 59.');
  const instant = now - dayCount * DAY - hourCount * 3_600_000 - minuteCount * 60_000;
  if (instant < Date.UTC(MIN_YEAR, 0, 1)) throw new RangeError('Введи меньшую длительность.');
  return instant;
}

export function dateFields(instant, zone) {
  const { year, month, day, hour, minute } = partsAt(instant, zone);
  const two = (value) => String(value).padStart(2, '0');
  return { date: `${String(year).padStart(4, '0')}-${two(month)}-${two(day)}`, time: `${two(hour)}:${two(minute)}` };
}

function addMonths(date, amount) {
  const offset = date.month - 1 + amount;
  const year = date.year + Math.floor(offset / 12);
  const month = offset % 12 + 1;
  return { ...date, year, month, day: Math.min(date.day, lastDay(year, month)) };
}

function dayMillis({ year, month, day }) {
  return Date.UTC(year, month - 1, day);
}

function addDays(date, amount) {
  const target = new Date(dayMillis(date) + amount * DAY);
  return { ...date, year: target.getUTCFullYear(), month: target.getUTCMonth() + 1, day: target.getUTCDate() };
}

function millisWithinSecond(instant) {
  return ((instant % 1000) + 1000) % 1000;
}

export function elapsed(start, now, zone) {
  now = Math.max(now, start);
  const first = partsAt(start, zone);
  const current = partsAt(now, zone);
  const fraction = millisWithinSecond(start);
  let monthCount = (current.year - first.year) * 12 + current.month - first.month;
  let monthDate = addMonths(first, monthCount);
  let monthAnchor = monthCount ? inZone(monthDate, zone) + fraction : start;
  if (monthAnchor > now) {
    monthDate = addMonths(first, --monthCount);
    monthAnchor = monthCount ? inZone(monthDate, zone) + fraction : start;
  }
  // A month boundary may land in a skipped local hour. Count days from the actual anchor.
  const anchorDate = monthCount ? partsAt(monthAnchor, zone) : first;
  let days = Math.max(0, (dayMillis(current) - dayMillis(anchorDate)) / DAY);
  let dayAnchor = days ? inZone(addDays(anchorDate, days), zone) + fraction : monthAnchor;
  while (dayAnchor > now) {
    --days;
    dayAnchor = days ? inZone(addDays(anchorDate, days), zone) + fraction : monthAnchor;
  }
  const remainder = Math.floor((now - dayAnchor) / 1000);
  const total = Math.floor((now - start) / 1000);
  return {
    years: Math.floor(monthCount / 12), months: monthCount % 12, days,
    hours: Math.floor(remainder / 3600), minutes: Math.floor(remainder / 60) % 60,
    calendarSeconds: remainder % 60, seconds: total % 60,
    totalDays: Math.floor(total / 86_400), dayHours: Math.floor(total / 3600) % 24, dayMinutes: Math.floor(total / 60) % 60,
  };
}

export function anniversary(start, now, zone) {
  now = Math.max(now, start);
  const first = partsAt(start, zone);
  const current = partsAt(now, zone);
  const fraction = millisWithinSecond(start);
  let years = current.year - first.year;
  const thisDate = addMonths(first, years * 12);
  let previous = years ? inZone(thisDate, zone) + fraction : start;
  const today = years > 0 && dayMillis(current) === dayMillis(partsAt(previous, zone));
  if (previous > now) {
    --years;
    previous = years ? inZone(addMonths(first, years * 12), zone) + fraction : start;
  }
  const nextDate = addMonths(first, (years + 1) * 12);
  const next = inZone(nextDate, zone) + fraction;
  const daysUntil = (dayMillis(partsAt(next, zone)) - dayMillis(current)) / DAY;
  return { next, progress: (now - previous) / (next - previous), daysUntil, today };
}
