import { anniversary, elapsed } from './time.mjs';

const byId = id => document.getElementById(id);
const stage = byId('stage');
const plural = new Intl.PluralRules('ru');
const number = new Intl.NumberFormat('ru');
const unitLabels = {
  years: { one: 'год', few: 'года', many: 'лет' },
  months: { one: 'месяц', few: 'месяца', many: 'месяцев' },
  days: { one: 'день', few: 'дня', many: 'дней' },
};
const units = Object.keys(unitLabels).map(key => ({ key, value: byId(`${key}-value`), label: byId(`${key}-label`) }));
const picture = {
  first: byId('photo-first'), second: byId('photo-second'), cover: byId('photo-cover'),
};
const clock = byId('clock');
const anniversaryPanel = byId('anniversary');
let calendar;
let lastAnniversaryKey;

function dayText(zone) {
  if (calendar?.zone !== zone) {
    calendar = {
      zone,
      full: new Intl.DateTimeFormat('ru', { timeZone: zone, day: 'numeric', month: 'long', year: 'numeric' }),
      short: new Intl.DateTimeFormat('ru', { timeZone: zone, day: 'numeric', month: 'long' }),
    };
  }
  return calendar;
}

function setText(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

export function showPhoto(image, photo, fallback = null) {
  const src = photo === '@demo' ? '' : photo;
  if ((image.getAttribute('src') || '') === src) return;
  image.hidden = true;
  if (fallback) fallback.hidden = true;
  if (!src) {
    image.removeAttribute('src');
    return;
  }
  image.referrerPolicy = 'no-referrer';
  image.onload = () => {
    image.hidden = false;
    if (fallback) fallback.hidden = true;
  };
  image.onerror = () => {
    image.hidden = true;
    if (fallback) fallback.hidden = false;
  };
  image.src = src;
}

export function renderWidget(widget) {
  for (const [name, color] of Object.entries(widget.colors)) stage.style.setProperty(`--w-${name}`, color);
  stage.dataset.font = widget.font;
  stage.dataset.shape = widget.shape;
  stage.dataset.density = widget.density;
  const started = widget.start !== null;
  const first = widget.names[0] || 'Ты';
  const second = widget.names[1] || 'Партнёр';
  const title = byId('widget-title');
  title.hidden = !widget.title;
  setText(title, widget.title);
  setText(byId('name-first'), first);
  setText(byId('name-second'), second);
  setText(byId('initial-first'), Array.from(first)[0].toLocaleUpperCase('ru'));
  setText(byId('initial-second'), Array.from(second)[0].toLocaleUpperCase('ru'));
  byId('portrait-row').hidden = !widget.blocks.avatars;
  showPhoto(picture.first, widget.blocks.avatars ? widget.photos.first : '');
  showPhoto(picture.second, widget.blocks.avatars ? widget.photos.second : '');
  const cover = widget.blocks.cover ? widget.photos.cover : '';
  byId('cover').hidden = !cover;
  picture.cover.style.objectPosition = widget.coverPosition;
  showPhoto(picture.cover, cover, byId('cover-fallback'));
  const note = byId('widget-note');
  note.hidden = !widget.blocks.note || !widget.note;
  setText(note, widget.note);

  const showCalendar = widget.format === 'calendar';
  byId('years-part').hidden = !showCalendar;
  byId('months-part').hidden = !showCalendar;
  byId('timer-numbers').dataset.format = widget.format;
  clock.hidden = widget.clock === 'none';
  anniversaryPanel.hidden = !started || !widget.blocks.anniversary;
  byId('timer-region').hidden = !started;
  byId('timer-empty').hidden = started;
  setText(byId('since'), started ? `с ${dayText(widget.zone).full.format(widget.start)}` : '');
  if (!started) {
    lastAnniversaryKey = null;
    for (const { value, label } of units) { setText(value, ''); setText(label, ''); }
    setText(clock, '');
    setText(byId('anniversary-date'), '');
    setText(byId('anniversary-days'), '');
    byId('anniversary-progress').setAttribute('aria-valuenow', '0');
    byId('anniversary-fill').style.transform = 'scaleX(0)';
  }
}

function unit(key, value) {
  return unitLabels[key][plural.select(value)] || unitLabels[key].many;
}

export function updateClock(widget, now) {
  const start = widget.start;
  if (start === null) return;
  const counts = elapsed(start, now, widget.zone);
  const byDays = widget.format === 'days';
  for (const { key, value, label } of units) {
    if (byDays && key !== 'days') continue;
    const amount = byDays ? counts.totalDays : counts[key];
    setText(value, number.format(amount));
    setText(label, unit(key, amount));
  }
  if (widget.clock !== 'none') {
    const time = byDays ? [counts.dayHours, counts.dayMinutes] : [counts.hours, counts.minutes];
    if (widget.clock === 'seconds') time.push(byDays ? counts.seconds : counts.calendarSeconds);
    setText(clock, time.map(value => String(value).padStart(2, '0')).join(':'));
  }

  const key = `${start}/${widget.zone}/${Math.floor(now / 60_000)}`;
  if (!widget.blocks.anniversary || key === lastAnniversaryKey) return;
  lastAnniversaryKey = key;
  const next = anniversary(start, now, widget.zone);
  setText(byId('anniversary-label'), next.today ? 'Сегодня годовщина!' : 'До годовщины');
  setText(byId('anniversary-date'), dayText(widget.zone).short.format(next.today ? now : next.next));
  setText(byId('anniversary-days'), next.today ? '♡' : `${next.daysUntil} ${unit('days', next.daysUntil)}`);
  const progress = next.today ? 1 : next.progress;
  byId('anniversary-fill').style.transform = `scaleX(${progress})`;
  byId('anniversary-progress').setAttribute('aria-valuenow', String(Math.round(progress * 100)));
}
