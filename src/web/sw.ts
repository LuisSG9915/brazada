/// <reference lib="webworker" />
import { precacheAndRoute, createHandlerBoundToURL, cleanupOutdatedCaches } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { syncNow } from './db/sync';
import { VIDEO_CACHE, handleVideoFetch } from './video-cache';
import { AUDIO_CACHE, handleAudioFetch } from './audio-cache';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | { url: string; revision: string | null })[] };

// Shell de la app precargado; /api/* y /privacidad.html nunca pasan por el fallback SPA.
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/api\//, /^\/privacidad\.html(?:\?|$)/, /^\/voz\//, /^\/ex-video\//, /^\/audio\//],
  }),
);

// Web Share Target: guarda la imagen compartida en un cache temporal y abre /compartir.
const SHARE_CACHE = 'brazada-share';
const SHARED_IMAGE_URL = '/__shared_image__';
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || url.origin !== self.location.origin || url.pathname !== '/share-target')
    return;
  event.respondWith(
    (async () => {
      try {
        const form = await event.request.formData();
        const file = form.get('image');
        if (file instanceof Blob && file.size > 0) {
          const cache = await caches.open(SHARE_CACHE);
          await cache.put(
            new Request(SHARED_IMAGE_URL),
            new Response(file, { headers: { 'content-type': file.type || 'image/png' } }),
          );
        }
      } catch {
        // Si el formData falla, redirigimos igualmente para que la pantalla informe al usuario.
      }
      return Response.redirect('/compartir', 303);
    })(),
  );
});

async function trimCache(cache: Cache, maxEntries: number): Promise<void> {
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  await Promise.all(keys.slice(0, keys.length - maxEntries).map((k) => cache.delete(k)));
}

// Fotos de ejercicios: no se precargan (≈35 MB); se guardan la primera vez que se ven (cache-first, FIFO max 240).
const EX_CACHE = 'brazada-ex-v1';
const EX_CACHE_MAX = 240;
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith('/ex/')) return;
  event.respondWith(
    caches.open(EX_CACHE).then(async (cache) => {
      const hit = await cache.match(event.request);
      if (hit) return hit;
      try {
        const res = await fetch(event.request);
        if (res.ok) {
          await cache.put(event.request, res.clone());
          void trimCache(cache, EX_CACHE_MAX);
        }
        return res;
      } catch {
        return new Response('', { status: 504, statusText: 'Offline' });
      }
    }),
  );
});

// Videos de ejercicios: se guardan completos (cache-first, FIFO max 80) y sintetizan 206 para Range offline.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith('/ex-video/'))
    return;
  event.respondWith(
    caches.open(VIDEO_CACHE).then(
      (cache) => handleVideoFetch(event.request, cache),
      () => fetch(event.request),
    ),
  );
});

// Pistas largas: las guardadas suenan sin conexión; las demás pasan de largo para empezar pronto.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith('/audio/'))
    return;
  event.respondWith(
    caches.open(AUDIO_CACHE).then(
      (cache) => handleAudioFetch(event.request, cache),
      () => fetch(event.request),
    ),
  );
});

// Decodificador WASM del escáner: se guarda la primera vez que se usa para que funcione sin conexión (cache-first).
const WASM_CACHE = 'brazada-wasm-v1';
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    !url.pathname.includes('/assets/') ||
    !url.pathname.endsWith('.wasm')
  )
    return;
  event.respondWith(
    caches.open(WASM_CACHE).then(async (cache) => {
      const hit = await cache.match(event.request);
      if (hit) return hit;
      try {
        const res = await fetch(event.request);
        if (res.ok) void cache.put(event.request, res.clone());
        return res;
      } catch {
        return new Response('', { status: 504, statusText: 'Offline' });
      }
    }),
  );
});

// Background Sync (Chrome Android): vacía la cola aunque la app esté cerrada.
self.addEventListener('sync', (event) => {
  const e = event as Event & { tag: string; waitUntil(p: Promise<unknown>): void };
  if (e.tag === 'brazada-sync') e.waitUntil(syncNow());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') void self.skipWaiting();
});

type SwPushAction = { action: string; title: string; url?: string };
type SwPushPayload = { title?: string; body?: string; url?: string; tag?: string; actions?: SwPushAction[] };
type SwNotificationData = { url?: string; actionUrls?: Record<string, string> };

const PUSH_ACTION_FALLBACK_URLS: Record<string, string> = {
  log_meal: '/comida/nueva',
  log_water: '/?quick=water',
  quick_voice: '/?quick=voice',
  close_day: '/cerrar-dia',
  log_weight: '/progreso',
};

self.addEventListener('push', (event) => {
  let data: SwPushPayload = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    const txt = event.data?.text();
    if (txt) data = { body: txt };
  }
  const title = data.title || 'Tali Fitness';
  const actionUrls: Record<string, string> = {};
  const actions: { action: string; title: string }[] = [];
  if (Array.isArray(data.actions)) {
    for (const item of data.actions) {
      if (!item || typeof item.action !== 'string' || typeof item.title !== 'string') continue;
      actions.push({ action: item.action, title: item.title });
      if (typeof item.url === 'string' && item.url.startsWith('/')) {
        actionUrls[item.action] = item.url;
      }
    }
  }
  const options: NotificationOptions & { actions?: { action: string; title: string }[] } = {
    body: data.body || 'Tienes un recordatorio pendiente.',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: data.tag || 'brazada-reminder',
    data: { url: data.url || '/comida/nueva', actionUrls } satisfies SwNotificationData,
    ...(actions.length > 0 ? { actions } : {}),
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;
  const notifData = event.notification.data as SwNotificationData | undefined;
  const actionUrl = event.action
    ? (notifData?.actionUrls?.[event.action] ?? PUSH_ACTION_FALLBACK_URLS[event.action])
    : undefined;
  const rawUrl = actionUrl || notifData?.url || '/comida/nueva';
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
