export const THEMES = {
  plain: { label: 'Нейтральная', background: '#f3f4f1', surface: '#ffffff', ink: '#232723', accent: '#396351' },
  rose: { label: 'Пудра', background: '#f1e1e2', surface: '#fffaf6', ink: '#472a36', accent: '#a43f5c' },
  tide: { label: 'Лагуна', background: '#d9efeb', surface: '#f5fffc', ink: '#214743', accent: '#167773' },
  lilac: { label: 'Сирень', background: '#eae1f7', surface: '#fcf8ff', ink: '#402a56', accent: '#784da5' },
  sun: { label: 'Мёд', background: '#f8e8ce', surface: '#fffbef', ink: '#523622', accent: '#a35b1f' },
  night: { label: 'Полночь', background: '#28293e', surface: '#171929', ink: '#f4dfeb', accent: '#e5a9c2' },
};

export const PHOTO_KEYS = ['first', 'second', 'cover'];
export const DEMO_START = Date.UTC(2024, 7, 24, 9);
export const MAX_PHOTO_URL = 1200;
export const MAX_PHOTO_DATA = 420_000;
export const DRAFT_STORAGE_KEY = 'love-widget.draft.v1';
const LOCAL_ZONE = new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const COLOR_KEYS = ['background', 'surface', 'ink', 'accent'];
const DEFAULT_BLOCKS = { avatars: true, anniversary: true, cover: true, note: true };

function text(value, max) {
  return typeof value === 'string' ? Array.from(value.trim()).slice(0, max).join('') : '';
}

function option(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

function calendarZone(value) {
  if (value === LOCAL_ZONE || value === 'UTC') return value;
  if (typeof value === 'string' && /^[A-Za-z0-9_+/-]{1,80}$/.test(value)) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return value;
    } catch { /* Prefer the local calendar when saved data is invalid. */ }
  }
  return LOCAL_ZONE;
}

export function normalizeWebPhoto(value) {
  if (typeof value !== 'string' || value.length > MAX_PHOTO_URL) return '';
  const trimmed = value.trim();
  if (!/^https:\/\//i.test(trimmed)) return '';
  try {
    const url = new URL(trimmed);
    if (!url.username && !url.password && url.protocol === 'https:' && url.href.length <= MAX_PHOTO_URL) return url.href;
  } catch { /* An incomplete URL stays in the field until it is valid. */ }
  return '';
}

function normalizePhoto(value) {
  if (typeof value !== 'string') return '';
  if (value.length <= MAX_PHOTO_DATA && /^data:image\/(?:jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return value;
  return normalizeWebPhoto(value);
}

export function themeColors(theme) {
  const preset = THEMES[theme];
  return Object.fromEntries(COLOR_KEYS.map(key => [key, preset[key]]));
}

export function createWidget() {
  return {
    start: null, zone: LOCAL_ZONE, names: ['', ''], title: '', note: '',
    photos: { first: '', second: '', cover: '' }, coverPosition: 'center',
    theme: 'plain', colors: themeColors('plain'), font: 'sans', shape: 'circle', density: 'airy',
    format: 'calendar', clock: 'seconds', blocks: { ...DEFAULT_BLOCKS },
  };
}

export function normalizeWidget(input) {
  const raw = input ?? {};
  const theme = typeof raw.theme === 'string' && Object.hasOwn(THEMES, raw.theme) ? raw.theme : 'plain';
  const colors = themeColors(theme);
  for (const key of COLOR_KEYS) {
    const value = raw.colors?.[key];
    if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) colors[key] = value.toLowerCase();
  }
  const blocks = { ...DEFAULT_BLOCKS };
  for (const key of Object.keys(blocks)) {
    if (typeof raw.blocks?.[key] === 'boolean') blocks[key] = raw.blocks[key];
  }
  const cover = raw.photos?.cover ?? '';
  const start = raw.start;
  return {
    start: Number.isSafeInteger(start) && start >= Date.UTC(1899, 11, 31) && start < Date.UTC(9999, 0, 1) ? start : null,
    zone: calendarZone(raw.zone),
    names: Array.isArray(raw.names) ? [text(raw.names[0], 36), text(raw.names[1], 36)] : ['', ''],
    title: text(raw.title, 44),
    note: text(raw.note, 140),
    photos: { first: normalizePhoto(raw.photos?.first), second: normalizePhoto(raw.photos?.second), cover: cover === '@demo' ? cover : normalizePhoto(cover) },
    coverPosition: option(raw.coverPosition, ['center', 'top', 'bottom'], 'center'),
    theme, colors,
    font: option(raw.font, ['serif', 'sans', 'mono'], 'sans'),
    shape: option(raw.shape, ['circle', 'soft', 'tile'], 'circle'),
    density: option(raw.density, ['airy', 'compact'], 'airy'),
    format: option(raw.format, ['calendar', 'days'], 'calendar'),
    clock: option(raw.clock, ['none', 'minutes', 'seconds'], 'seconds'),
    blocks,
  };
}

export function loadWidget(storage) {
  try {
    const saved = JSON.parse(storage.getItem(DRAFT_STORAGE_KEY));
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? normalizeWidget(saved) : null;
  } catch {
    return null;
  }
}

export function saveWidget(storage, widget) {
  try {
    storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(normalizeWidget(widget)));
    return true;
  } catch {
    return false;
  }
}
