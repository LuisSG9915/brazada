/// <reference lib="webworker" />
import { precacheAndRoute, createHandlerBoundToURL, cleanupOutdatedCaches } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { syncNow } from './db/sync';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | { url: string; revision: string | null })[] };

// Shell de la app precargado; /api/* nunca se cachea (va siempre a la red).
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/api\//] }));

// Fotos de ejercicios: no se precargan (≈19 MB); se guardan la primera vez que se ven (cache-first).
const EX_CACHE = 'brazada-ex-v1';
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith('/ex/')) return;
  event.respondWith(caches.open(EX_CACHE).then(async (cache) => {
    const hit = await cache.match(event.request);
    if (hit) return hit;
    const res = await fetch(event.request);
    if (res.ok) void cache.put(event.request, res.clone());
    return res;
  }));
});

// Decodificador WASM del escáner: se guarda la primera vez que se usa para que funcione sin conexión (cache-first).
const WASM_CACHE = 'brazada-wasm-v1';
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.includes('/assets/') || !url.pathname.endsWith('.wasm')) return;
  event.respondWith(caches.open(WASM_CACHE).then(async (cache) => {
    const hit = await cache.match(event.request);
    if (hit) return hit;
    const res = await fetch(event.request);
    if (res.ok) void cache.put(event.request, res.clone());
    return res;
  }));
});

// Background Sync (Chrome Android): vacía la cola aunque la app esté cerrada.
self.addEventListener('sync', (event) => {
  const e = event as Event & { tag: string; waitUntil(p: Promise<unknown>): void };
  if (e.tag === 'brazada-sync') e.waitUntil(syncNow());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') void self.skipWaiting();
});
