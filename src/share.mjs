import { normalizeWidget, PHOTO_KEYS } from './widget.mjs';

export const MAX_SHARE_LENGTH = 4000;
const BASE64URL = /^[a-zA-Z0-9_-]+$/;
const version = 'v1';
const photoTypes = { j: 'jpeg', w: 'webp' };

function toUrlBase64(base64) {
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromUrlBase64(base64) {
  const basic = base64.replace(/-/g, '+').replace(/_/g, '/');
  return basic + '='.repeat((4 - basic.length % 4) % 4);
}

function encodeText(text) {
  let bytes = '';
  for (const byte of new TextEncoder().encode(text)) bytes += String.fromCharCode(byte);
  return toUrlBase64(btoa(bytes));
}

function decodeText(base64) {
  const bytes = Uint8Array.from(atob(fromUrlBase64(base64)), character => character.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

// Detect cut-off URLs without keeping any data on a server.
function checksum(payload) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) hash = Math.imul(hash ^ payload.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function buildShareUrl(widget, href) {
  const snapshot = normalizeWidget(widget);
  if (snapshot.start === null) throw new Error('Сначала укажи дату начала или время вместе.');
  const url = new URL(href);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Открой сайт по его веб-адресу.');
  const images = [];
  for (const key of PHOTO_KEYS) {
    const photo = snapshot.photos[key];
    if (!photo.startsWith('data:')) continue;
    const type = photo.startsWith('data:image/webp;') ? 'w' : 'j';
    snapshot.photos[key] = `:${images.length}`;
    images.push(type + toUrlBase64(photo.slice(photo.indexOf(',') + 1)));
  }
  const payload = [encodeText(JSON.stringify(snapshot)), ...images].join('.');
  url.search = '';
  url.hash = `${version}.${checksum(payload)}.${payload}`;
  return url.href;
}

export function readShare(hash) {
  if (!hash || hash === '#') return null;
  const invalid = () => new Error('Эта ссылка повреждена или неполная. Попроси отправить её ещё раз.');
  if (hash.length > MAX_SHARE_LENGTH || !hash.startsWith(`#${version}.`)) throw invalid();
  const [digest, metadata, ...images] = hash.slice(version.length + 2).split('.');
  if (!metadata || images.length > PHOTO_KEYS.length) throw invalid();
  const segments = [metadata, ...images];
  if (!segments.every(part => BASE64URL.test(part)) || checksum(segments.join('.')) !== digest) throw invalid();
  try {
    const snapshot = JSON.parse(decodeText(metadata));
    if (!snapshot || !snapshot.photos) throw invalid();
    for (const key of PHOTO_KEYS) {
      const photo = snapshot.photos[key];
      if (typeof photo !== 'string' || !photo.startsWith(':')) continue;
      const segment = /^:[0-2]$/.test(photo) ? images[Number(photo[1])] : null;
      const type = segment && photoTypes[segment[0]];
      if (!type || segment.length < 2) throw invalid();
      const data = fromUrlBase64(segment.slice(1));
      atob(data); // Reject malformed encoding before showing the viewer.
      snapshot.photos[key] = `data:image/${type};base64,${data}`;
    }
    const widget = normalizeWidget(snapshot);
    if (widget.start === null) throw invalid();
    return widget;
  } catch {
    throw invalid();
  }
}
