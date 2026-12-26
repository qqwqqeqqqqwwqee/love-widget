import { DRAFT_STORAGE_KEY, normalizeWidget } from './widget.mjs';

export const MAX_WIDGET_BYTES = 720_000;
const inviteFormat = /^[A-Za-z0-9_-]{22}$/;
const loginFormat = /^[a-z0-9][a-z0-9_-]{2,23}$/;
const loginSuffix = '@login.love-widget.invalid';

export function loginAddress(value) {
  const login = value.trim().toLowerCase();
  if (!loginFormat.test(login)) {
    throw new Error('Логин — от 3 до 24 символов: латинские буквы, цифры, _ и -. Начни с буквы или цифры.');
  }
  return login + loginSuffix;
}

export function loginName(address) {
  const value = address?.toLowerCase() ?? '';
  const login = value.endsWith(loginSuffix) ? value.slice(0, -loginSuffix.length) : '';
  return loginFormat.test(login) ? login : null;
}

export function signInAddress(value) {
  const identifier = value.trim().toLowerCase();
  // Existing accounts still sign in to the same Firebase UID.
  return identifier.includes('@') ? cleanEmail(identifier) : loginAddress(identifier);
}

// Also exported for cached clients from before the login form was changed.
export function cleanEmail(value) {
  const address = value.trim().toLowerCase();
  if (address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new Error('Логин введён неверно.');
  return address;
}

export function newInviteCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

export function readInviteCode(url) {
  const code = url.searchParams.get('i');
  return code && inviteFormat.test(code) ? code : null;
}

export function inviteHref(href, code) {
  if (!inviteFormat.test(code)) throw new Error('Некорректный код приглашения.');
  const url = new URL(href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('i', code);
  // The emulator flag is local only; keep it when testing a full invitation flow.
  if (['127.0.0.1', 'localhost'].includes(url.hostname) && new URL(href).searchParams.get('emulator') === '1') {
    url.searchParams.set('emulator', '1');
  }
  return url.href;
}

export function privateWidget(value) {
  const widget = normalizeWidget(value);
  if (widget.photos.cover === '@demo') widget.photos.cover = '';
  return widget;
}

// Merge each independent field against the version actually opened in the editor.
// A date and its calendar zone must travel together. Never mix two theme presets.
export function mergeWidget(base, local, remote) {
  const conflicts = [];
  const widget = structuredClone(remote);
  const groups = [['start', 'zone'], ['theme', 'colors']];
  for (const keys of groups) {
    const differs = (a, b) => keys.some(key => !sameSettings(a[key], b[key]));
    if (!differs(base, local)) continue;
    if (differs(base, remote) && differs(local, remote)) conflicts.push(keys[0]);
    for (const key of keys) widget[key] = structuredClone(local[key]);
  }
  function mergeFields(before, mine, theirs, target, prefix = '') {
    for (const key of Object.keys(before)) {
      if (!prefix && groups.some(group => group.includes(key))) continue;
      if (before[key] && typeof before[key] === 'object') {
        mergeFields(before[key], mine[key], theirs[key], target[key], `${prefix}${key}.`);
      } else if (mine[key] !== before[key]) {
        if (theirs[key] !== before[key] && theirs[key] !== mine[key]) conflicts.push(prefix + key);
        target[key] = mine[key];
      }
    }
  }
  mergeFields(base, local, remote, widget);
  return { widget, conflicts };
}

export function readBrowserDraft(storage, uid) {
  try {
    const raw = storage.getItem(DRAFT_STORAGE_KEY);
    const record = JSON.parse(raw);
    if (!record || !Array.isArray(record.names)) return null;
    if (Object.hasOwn(record, 'cloudOwner') && record.cloudOwner !== uid) return null;
    return { raw, widget: privateWidget(record) };
  } catch {
    return null;
  }
}

export function claimBrowserDraft(storage, uid, raw) {
  if (readBrowserDraft(storage, uid)?.raw !== raw) throw new Error('Черновик изменился. Открой сайт заново.');
  const record = JSON.parse(raw);
  if (record.cloudOwner === uid) return;
  try {
    storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ ...record, cloudOwner: uid }));
  } catch {
    throw new Error('Браузер не смог привязать старый черновик к аккаунту. Он остался на этом устройстве.');
  }
}

function withinBudget(text) {
  return text.length <= MAX_WIDGET_BYTES && new TextEncoder().encode(text).length <= MAX_WIDGET_BYTES;
}

export function encodeWidget(widget) {
  const serialized = JSON.stringify({ version: 1, widget: privateWidget(widget) });
  if (!withinBudget(serialized)) throw new Error('Фотографии слишком большие для сохранения. Попробуй заменить одну из них.');
  return serialized;
}

// A backup must already match the persisted schema. A legacy import is normalized separately.
function sameSettings(source, normalized) {
  if (source === normalized) return true;
  if (!source || !normalized || typeof source !== 'object' || typeof normalized !== 'object') return false;
  if (Array.isArray(source) !== Array.isArray(normalized)) return false;
  const keys = Object.keys(normalized);
  return Object.keys(source).length === keys.length
    && keys.every(key => Object.hasOwn(source, key) && sameSettings(source[key], normalized[key]));
}

export function decodeWidget(serialized) {
  if (typeof serialized !== 'string' || !withinBudget(serialized)) throw new Error('Размер файла виджета превышен.');
  try {
    const { version, widget } = JSON.parse(serialized);
    if (version !== 1 || !widget || Array.isArray(widget) || typeof widget !== 'object' || !Array.isArray(widget.names)) throw new Error();
    const result = privateWidget(widget);
    if (!sameSettings(widget, result)) throw new Error();
    return result;
  } catch {
    throw new Error('Не удалось прочитать данные виджета.');
  }
}
