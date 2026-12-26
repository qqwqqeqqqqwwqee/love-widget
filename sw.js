// Keep only the public offline page and its two static assets. No request URL,
// login state, photo or Firestore response is ever added at runtime.
const scope = self.registration.scope;
const prefix = `love-widget:${scope}:`;
const version = `${prefix}offline-1`;
const offline = new URL('./offline.html', scope).href;
const files = [offline, new URL('./assets/heart.svg', scope).href, new URL('./styles.css', scope).href];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache => cache.addAll(files)));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== version) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const navigation = request.mode === 'navigate';
  if (!navigation && !files.includes(request.url)) return;
  event.respondWith(fetch(request).catch(async () => {
    const cache = await caches.open(version);
    return await cache.match(navigation ? offline : request.url) || Response.error();
  }));
});
