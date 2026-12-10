/* Maghi in Fuga v5.0 — Alchimia & Draghi Service Worker
   - App shell (HTML/JS/CSS/manifest): NETWORK-FIRST, cache fallback (ignoreSearch) → updates arrive immediately, works offline.
   - /assets/: CACHE-FIRST with runtime fill → instant reloads, full offline play after the first session.
   Isolated cache namespace ('maghi-v5-*') so v4.0 on the same origin is never touched! */
const CACHE = 'maghi-v5-2';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './audio.js',
  './game.js',
  './manifest.json'
];
// Optional files (may not exist yet): cached individually so one 404 never breaks installation
const OPTIONAL = [
  './assets/ui/icon-192.png',
  './assets/ui/icon-512.png',
  './assets/ui/icon-maskable-512.png',
  './assets/ui/apple-touch-icon.png',
  './assets/ui/badge_lampo.png',
  './assets/ui/emblem_victory.png',
  './assets/ui/hero_portrait.png',
  './assets/ui/ui_book.png',
  './assets/ui/ui_gear.png',
  './assets/ui/ui_sound.png',
  './assets/ui/ui_pause.png',
  './assets/ui/ui_wands.png',
  './assets/ui/gem_lampo.png',
  './assets/ui/gem_braci.png',
  './assets/ui/gem_rovo.png',
  './assets/ui/gem_brina.png',
  './assets/ui/gem_onda.png',
  './assets/arenas/title_banner.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL);
    await Promise.allSettled(OPTIONAL.map((url) => cache.add(url)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('maghi-v5-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const isCacheable = (res) => res && res.status === 200 && res.type === 'basic';

async function networkFirst(event) {
  const req = event.request;
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (isCacheable(res)) event.waitUntil(cache.put(req, res.clone()));
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const shell = await cache.match('./index.html', { ignoreSearch: true });
      if (shell) return shell;
    }
    return new Response('Offline', { status: 503, statusText: 'Offline', headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}

async function cacheFirst(event) {
  const req = event.request;
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (isCacheable(res)) event.waitUntil(cache.put(req, res.clone()));
    return res;
  } catch (err) {
    return new Response('', { status: 504, statusText: 'Offline asset' });
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Media range requests (e.g. <audio> MP3 streaming) bypass the cache: 206 responses can't be stored
  if (req.headers.has('range')) return;

  if (url.pathname.includes('/assets/')) {
    event.respondWith(cacheFirst(event));
  } else {
    event.respondWith(networkFirst(event));
  }
});
