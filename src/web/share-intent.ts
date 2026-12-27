import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { localDb } from './db/local';

/** Mismas claves que usa el service worker para el share_target de la PWA. */
const SHARE_CACHE = 'brazada-share';
const SHARED_IMAGE_URL = '/__shared_image__';
/** Texto compartido desde otra app, pendiente de que /compartir lo muestre. */
export const SHARED_TEXT_KEY = 'shared_text';

const MAX_TEXT = 500;
const MAX_DATA_URL = 4_000_000;
const JPEG_DATA_URL = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;

type Shared = { kind?: string; dataUrl?: unknown; text?: unknown };

interface ShareIntentPlugin {
  consume(): Promise<Shared>;
  addListener(event: 'shared', cb: () => void): Promise<PluginListenerHandle>;
}

const ShareIntent = registerPlugin<ShareIntentPlugin>('ShareIntent');

const isAndroidApp = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

/**
 * Guarda lo compartido donde /compartir ya sabe leerlo (imagen en la caché del share_target, texto en meta).
 * Lo compartido es input no confiable: se valida forma y tamaño aunque Android ya lo haya filtrado.
 */
export async function storeShared(r: Shared): Promise<boolean> {
  if (
    r.kind === 'image' &&
    typeof r.dataUrl === 'string' &&
    r.dataUrl.length <= MAX_DATA_URL &&
    JPEG_DATA_URL.test(r.dataUrl)
  ) {
    if (typeof caches === 'undefined') return false;
    const blob = await (await fetch(r.dataUrl)).blob();
    const cache = await caches.open(SHARE_CACHE);
    await cache.put(new Request(SHARED_IMAGE_URL), new Response(blob, { headers: { 'content-type': 'image/jpeg' } }));
    await localDb.meta.delete(SHARED_TEXT_KEY);
    return true;
  }
  if (r.kind === 'text' && typeof r.text === 'string' && r.text.trim()) {
    await localDb.meta.put({ key: SHARED_TEXT_KEY, value: r.text.trim().slice(0, MAX_TEXT) });
    return true;
  }
  return false;
}

/** Revisa si Android entregó algo compartido (al abrir y cada vez que llega otro) y navega a /compartir. */
export function installNativeShare(navigate: (path: string) => void): () => void {
  if (!isAndroidApp()) return () => undefined;
  let alive = true;
  const check = async () => {
    try {
      const r = await ShareIntent.consume();
      if (alive && (await storeShared(r))) navigate('/compartir');
    } catch {
      /* sin plugin (web) o sin almacenamiento */
    }
  };
  void check();
  const handle = ShareIntent.addListener('shared', () => void check());
  return () => {
    alive = false;
    void handle.then((h) => h.remove()).catch(() => undefined);
  };
}
