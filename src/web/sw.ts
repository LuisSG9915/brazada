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

self.addEventListener('push', (event) => {
  let data: { title?: string; body?: string; url?: string; tag?: string } = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    const txt = event.data?.text();
    if (txt) data = { body: txt };
  }
  const title = data.title || 'Brazada';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || 'Tienes un recordatorio pendiente.',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: data.tag || 'brazada-reminder',
      data: { url: data.url || '/comida/nueva' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = (event.notification.data as { url?: string } | undefined)?.url || '/comida/nueva';
  const targetUrl = new URL(rawUrl, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
      for (const client of list) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          if ('navigate' in client) await client.navigate(targetUrl).catch(() => undefined);
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    }),
  );
});
