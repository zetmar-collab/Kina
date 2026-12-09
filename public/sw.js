const SCOPE = new URL(self.registration.scope).pathname;
const CACHE_PREFIX = `kinowo-${SCOPE}-`;
const CACHE = `${CACHE_PREFIX}__BUILD_ID__`;
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const shell = await fetch(SCOPE, { cache: 'reload' });
    if (!shell.ok) throw new Error('Nie można zapisać aplikacji offline');
    const html = await shell.clone().text();
    const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
      .map(match => new URL(match[1], self.registration.scope))
      .filter(url => url.origin === location.origin && url.pathname.startsWith(`${SCOPE}assets/`))
      .map(url => url.href);
    await cache.addAll([...new Set([...assets, `${SCOPE}manifest.webmanifest`, `${SCOPE}icon.svg`, `${SCOPE}icon-192.png`, `${SCOPE}icon-512.png`])]);
    await cache.put(SCOPE, shell);
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith(SCOPE)) return;
  const pathname = url.pathname.slice(SCOPE.length);
  if (pathname.startsWith('api/') || pathname.startsWith('data/')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).then(response => { if (response.ok) { const copy = response.clone(); event.waitUntil(caches.open(CACHE).then(cache => cache.put(SCOPE, copy))); } return response; }).catch(() => caches.match(SCOPE)));
  } else {
    // Same-origin immutable assets may have Vary: Origin (e.g. Vite preview).
    // Their bytes are identical for navigation, module preload and installation requests.
    event.respondWith(caches.match(event.request, { ignoreVary: true }).then(cached => cached || fetch(event.request).then(response => { if (response.ok) { const copy = response.clone(); event.waitUntil(caches.open(CACHE).then(cache => cache.put(event.request, copy))); } return response; })));
  }
});
