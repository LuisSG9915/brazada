import { isPublicPage } from '../public-pages';
import { aiBlockedMessage } from '../ai-blocked';
import type { EntityName } from '../../shared/entities';
import { DATA_PULLED_EVENT, setSyncStatus } from '../sync-status';
import { hydratePreferences } from './preferences';
import { localOwner, setLocalOwner } from './account';
import {
  ENTITIES,
  localDb,
  localKey,
  getRejected,
  claimPendingAi,
  listPendingAi,
  releaseStalePendingAi,
  updatePendingAi,
  type OutboxEntry,
  type Row,
} from './local';

// 50 mutaciones ≈ 250 consultas D1 por petición: lejos del límite por invocación.
export const SYNC_BATCH = 50;
export const SYNC_LOCK_NAME = 'brazada-sync';
export const AUTH_EXPIRED_EVENT = 'brazada:auth-expired';

export class SyncAuthError extends Error {
  readonly status = 401;
  constructor() {
    super('sync 401');
    this.name = 'SyncAuthError';
  }
}

type SyncResponse = {
  /** Cuenta de la sesión; ausente en servidores anteriores. */
  user_id?: string;
  applied: string[];
  rejected: { id: string; reason: string }[];
  changes: { entity: EntityName; data: Record<string, unknown> }[];
  cursor: string | null;
  /** Versión de la base del servidor; cambia si se restauró un respaldo. */
  epoch?: string | null;
  /** Cambios con hora futura (reloj adelantado) y la hora con que quedaron. */
  clipped?: { entity: EntityName; id: string; updated_at: string }[];
  /** Hay más cambios del servidor por traer (la respuesta es una página). */
  more?: boolean;
};

let memoryLock: Promise<unknown> = Promise.resolve();

function withSyncLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request(SYNC_LOCK_NAME, () => fn()) as Promise<T>;
  }
  const prev = memoryLock;
  let release!: () => void;
  memoryLock = new Promise<void>((resolve) => {
    release = resolve;
  });
  return prev.then(fn, fn).finally(release);
}

function handleUnauthorized(): void {
  stopAutoSync();
  if (typeof window === 'undefined' || typeof location === 'undefined') return;
  if (isPublicPage(location.pathname)) return;
  window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
  const isJsdomDefault =
    typeof navigator !== 'undefined' &&
    /jsdom/i.test(navigator.userAgent) &&
    Object.prototype.toString.call(location) === '[object Location]';
  if (!isJsdomDefault) {
    if (typeof location.replace === 'function') location.replace('/login');
    else if (typeof location.assign === 'function') location.assign('/login');
  }
}

/** Error HTTP del servidor (429/5xx...): `retryAfterMs` viene de la cabecera Retry-After si existe. */
export class SyncHttpError extends Error {
  constructor(
    readonly status: number,
    readonly retryAfterMs: number | null,
  ) {
    super(`sync ${status}`);
  }
}

function retryAfterMs(h: string | null): number | null {
  if (!h) return null;
  const secs = Number(h);
  if (Number.isFinite(secs)) return Math.max(0, secs) * 1000;
  const at = Date.parse(h);
  return Number.isNaN(at) ? null : Math.max(0, at - Date.now());
}

/** Espera tras fallos seguidos: 30 s, 1 min, 2 min… hasta 15 min (o lo que pida Retry-After). */
export function backoffMs(failures: number, retryAfter: number | null = null): number {
  const exp = Math.min(30_000 * 2 ** Math.max(0, failures - 1), 15 * 60_000);
  return retryAfter != null ? Math.min(Math.max(retryAfter, 1000), 15 * 60_000) : exp;
}

/** Tope por petición: una red que no contesta no debe retener el candado de sincronización. */
export const SYNC_TIMEOUT_MS = 30_000;
/** Menor que los 2 min tras los que una captura «en proceso» se considera abandonada. */
const AI_TIMEOUT_MS = 60_000;
/** Cortes por tiempo que se reintentan antes de avisar a la persona. */
const AI_MAX_TIMEOUTS = 3;

/** Corre `fn` con una señal que aborta a los `ms`; cubre también la lectura del cuerpo. */
async function withAbort<T>(ms: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fn(ctl.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function postBatch(fetchFn: typeof fetch, batch: OutboxEntry[]): Promise<SyncResponse> {
  const cursor = ((await localDb.meta.get('cursor'))?.value as string | undefined) ?? null;
  const owner = await localOwner();
  return withAbort(SYNC_TIMEOUT_MS, async (signal) => {
    const res = await fetchFn('/api/sync', {
      method: 'POST',
      signal,
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        cursor,
        // De quién es esta base: si la sesión es de otra cuenta, el servidor responde 409 y no se mezcla nada.
        ...(owner ? { user_id: owner } : {}),
        // Tablas que esta versión conoce: el servidor no manda filas de otras (romperían la sincronización).
        entities: ENTITIES,
        mutations: batch.map(({ id, entity, op, data, updated_at }) => ({ id, entity, op, data, updated_at })),
      }),
    });
    if (res.status === 401) {
      handleUnauthorized();
      throw new SyncAuthError();
    }
    if (!res.ok) throw new SyncHttpError(res.status, retryAfterMs(res.headers.get('retry-after')));
    return (await res.json()) as SyncResponse;
  });
}

const sameRow = (a: Record<string, unknown> | undefined, b: Record<string, unknown>) =>
  !!a && Object.keys(b).every((k) => (a[k] ?? null) === (b[k] ?? null));

/**
 * Aplica cambios del servidor. Si hay una mutación pendiente en outbox para la misma
 * (entity, id), no se sobrescribe (incluso si el reloj local va atrasado). Sin pendientes,
 * con updated_at igual gana el servidor (trae valores derivados: nutrientes, carga, Hooper…).
 * Devuelve cuántas filas cambiaron de verdad: el solape del cursor repite las ya vistas.
 */
async function applyChanges(changes: SyncResponse['changes']): Promise<number> {
  if (!changes.length) return 0;
  let changed = 0;
  const keyed = changes.map(({ entity, data }) => ({ entity, data, id: localKey(entity, data) }));
  const profiles: Record<string, unknown>[] = [];
  // Una transacción: pendientes, lecturas y escrituras ven lo mismo y un `save()` concurrente espera.
  await localDb.transaction('rw', localDb.tables, async () => {
    changed = 0;
    const pending = new Set((await localDb.outbox.toArray()).map((m) => `${m.entity}\u0000${m.id}`));
    const ids = new Map<string, string[]>();
    for (const c of keyed) {
      if (pending.has(`${c.entity}\u0000${c.id}`)) continue;
      const list = ids.get(c.entity) ?? [];
      list.push(c.id);
      ids.set(c.entity, list);
    }
    // Estado vigente por fila: un mismo id repetido en la página compara contra lo ya decidido.
    const current = new Map<string, Row | undefined>();
    for (const [entity, list] of ids) {
      const rows = (await localDb.table(entity).bulkGet(list)) as (Row | undefined)[];
      list.forEach((id, n) => current.set(`${entity}\u0000${id}`, rows[n]));
    }
    const puts = new Map<string, Row[]>();
    for (const { entity, data, id } of keyed) {
      const key = `${entity}\u0000${id}`;
      if (pending.has(key)) continue;
      const cur = current.get(key);
      if (cur?.updated_at && String(cur.updated_at) > String(data.updated_at ?? '')) continue;
      const row = { ...data, id };
      if (!sameRow(cur, row)) changed++;
      current.set(key, row);
      const list = puts.get(entity) ?? [];
      list.push(row);
      puts.set(entity, list);
      if (entity === 'profile') profiles.push(data);
    }
    for (const [entity, rows] of puts) await localDb.table(entity).bulkPut(rows);
  });
  for (const data of profiles) await hydratePreferences(data);
  return changed;
}

/** Con la hora del futuro, este teléfono descartaría lo que el servidor calcule o corrija después. */
async function fixClipped(clipped: SyncResponse['clipped'], batch: OutboxEntry[]): Promise<void> {
  for (const c of clipped ?? []) {
    const sent = batch.filter((m) => m.entity === c.entity && m.id === c.id).at(-1);
    if (!sent || !(ENTITIES as readonly string[]).includes(c.entity)) continue;
    const table = localDb.table(c.entity);
    await localDb.transaction('rw', table, async () => {
      const row = (await table.get(c.id)) as Row | undefined;
      if (row && row.updated_at === sent.updated_at) await table.update(c.id, { updated_at: c.updated_at });
    });
  }
}

/**
 * El servidor volvió a un respaldo: lo ya enviado después de ese punto se perdió allá y aquí ya no está en la cola. Se
 * encola todo con su hora original; lo que el servidor aún tenga igual o más nuevo no cambia.
 */
async function resendAll(epoch: string): Promise<void> {
  await localDb.transaction('rw', localDb.tables, async () => {
    const pending = new Set((await localDb.outbox.toArray()).map((m) => `${m.entity}\u0000${m.id}`));
    // El perfil primero (trae el permiso de datos de salud) y los padres antes que sus hijos.
    const first: EntityName[] = ['profile', 'recipe', 'meal', 'workout', 'medication', 'habit'];
    for (const entity of [...first, ...ENTITIES.filter((e) => !first.includes(e))]) {
      const rows = (await localDb.table(entity).toArray()) as Row[];
      await localDb.outbox.bulkAdd(
        rows
          .filter((r) => r.updated_at && !pending.has(`${entity}\u0000${r.id}`))
          .map((r) => ({
            id: r.id,
            entity,
            op: r.deleted_at ? ('delete' as const) : ('upsert' as const),
            data: r.deleted_at ? {} : r,
            updated_at: r.updated_at!,
          })),
      );
    }
    await localDb.meta.delete('cursor');
    await localDb.meta.put({ key: 'sync_epoch', value: epoch });
  });
}

async function runSync(fetchFn: typeof fetch): Promise<{ sent: number; received: number }> {
  let sent = 0;
  let received = 0;
  let changed = 0;
  let more: boolean;
  let pulls = 0;
  do {
    const batch = await localDb.outbox.orderBy('seq').limit(SYNC_BATCH).toArray();
    const res = await postBatch(fetchFn, batch);
    if (res.user_id && !(await localOwner())) await setLocalOwner(res.user_id);
    const rejectedIds = new Map(res.rejected.map((r) => [r.id, r.reason]));
    const at = new Date().toISOString();
    await localDb.transaction(
      'rw',
      localDb.outbox,
      localDb.meta,
      localDb.table('goal'),
      localDb.table('week_goal'),
      async () => {
        await localDb.outbox.bulkDelete(batch.map((m) => m.seq!));
        const known = await getRejected();
        // Lo que se vuelve a mandar deja de estar rechazado, salvo que el servidor lo rechace otra vez.
        const resent = new Set(batch.map((m) => `${m.entity}\u0000${m.id}`));
        const prev = known.filter((r) => !resent.has(`${r.entity}\u0000${r.id}`));
        if (prev.length !== known.length) {
          if (prev.length) await localDb.meta.put({ key: 'rejected', value: prev });
          else await localDb.meta.delete('rejected');
        }
        if (rejectedIds.size) {
          const added = batch
            .filter((m) => rejectedIds.has(m.id))
            .map((m) => ({ id: m.id, entity: m.entity, reason: rejectedIds.get(m.id)!, at }));
          await localDb.meta.put({ key: 'rejected', value: [...prev, ...added] });
          // Una meta que el servidor no acepta no se queda en el teléfono; si había una versión anterior, viene en `changes`.
          for (const r of added) {
            if (
              (r.entity === 'goal' || r.entity === 'week_goal') &&
              r.reason !== 'consentimiento_requerido' &&
              !(await localDb.outbox.where('id').equals(r.id).count())
            ) {
              await localDb.table(r.entity).delete(r.id);
            }
          }
        }
      },
    );
    // El cursor avanza solo después de aplicar: si la app muere a la mitad, el siguiente pull lo repite.
    await fixClipped(res.clipped, batch);
    changed += await applyChanges(res.changes);
    const epoch = (await localDb.meta.get('sync_epoch'))?.value as string | undefined;
    if (res.epoch && epoch && epoch !== res.epoch) await resendAll(res.epoch);
    else {
      if (res.cursor) await localDb.meta.put({ key: 'cursor', value: res.cursor });
      if (res.epoch && !epoch) await localDb.meta.put({ key: 'sync_epoch', value: res.epoch });
    }
    sent += batch.length;
    received += res.changes.length;
    more = res.more === true;
    // Tope por corrida: un servidor que siempre diga «hay más» no deja el ciclo girando.
  } while (((await localDb.outbox.count()) > 0 || more) && ++pulls < 100);
  if (changed > 0 && typeof window !== 'undefined') window.dispatchEvent(new Event(DATA_PULLED_EVENT));
  return { sent, received };
}

/** Una sola corrida a la vez en esta pestaña; entre pestañas protege el reclamo atómico en Dexie. */
let pendingAiRun: Promise<{ processed: number; ready: number; failed: number }> | null = null;

/**
 * Procesa capturas guardadas offline en `pending_ai` (comida → /api/meals/parse, dictado → /api/ai/quick-log).
 * Manda `Idempotency-Key: <id>`: un reintento tras un corte de red no cobra otra vez la IA. Nunca lanza.
 */
export function processPendingAi(
  fetchFn: typeof fetch = fetch,
): Promise<{ processed: number; ready: number; failed: number }> {
  if (!pendingAiRun) {
    pendingAiRun = runPendingAi(fetchFn).finally(() => {
      pendingAiRun = null;
    });
  }
  return pendingAiRun;
}

async function runPendingAi(fetchFn: typeof fetch): Promise<{ processed: number; ready: number; failed: number }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { processed: 0, ready: 0, failed: 0 };
  }
  await releaseStalePendingAi().catch(() => 0);
  const pending = await listPendingAi('pending');
  let processed = 0;
  let ready = 0;
  let failed = 0;
  for (const queued of pending) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) break;
    const item = await claimPendingAi(queued.id).catch(() => null);
    if (!item) continue; // otra pestaña/llamada ya lo tomó o lo descartaron
    const attempts = (item.attempts ?? 0) + 1;
    try {
      const isQuick = item.kind === 'quick_log';
      const body: Record<string, unknown> = isQuick ? { text: item.text?.trim() ?? '' } : { slot: item.slot };
      if (!isQuick) {
        if (item.text?.trim()) body.text = item.text.trim();
        if (item.photo_data_url) body.image = item.photo_data_url;
        if (item.cooking_method && item.cooking_method !== 'ninguno') body.cooking_method = item.cooking_method;
      }

      const { res, parsed, blocked } = await withAbort(AI_TIMEOUT_MS, async (signal) => {
        const r = await fetchFn(isQuick ? '/api/ai/quick-log' : '/api/meals/parse', {
          method: 'POST',
          signal,
          credentials: 'include',
          headers: { 'content-type': 'application/json', 'idempotency-key': item.id },
          body: JSON.stringify(body),
        });
        return {
          res: r,
          parsed: r.ok ? ((await r.json()) as { error?: string; crisis?: string; message?: string } | null) : null,
          blocked: r.ok ? null : aiBlockedMessage({ body: await r.json().catch(() => null) }),
        };
      });
      if (res.status === 401) {
        await updatePendingAi(item.id, { status: 'pending', claimed_at: undefined });
        handleUnauthorized();
        break;
      }
      if (res.status === 409) {
        // El servidor aún procesa esta misma clave (otro envío): se reintenta en la siguiente corrida.
        await updatePendingAi(item.id, { status: 'pending', claimed_at: undefined });
        continue;
      }
      processed++;
      if (!res.ok) {
        const msg =
          blocked ??
          (res.status === 429
            ? 'Llegaste al límite de interpretaciones de hoy.'
            : `No se pudo analizar (${res.status}).`);
        await updatePendingAi(item.id, { status: 'error', error: msg, attempts, claimed_at: undefined });
        failed++;
        continue;
      }
      if (parsed?.error === 'no_entendido') {
        await updatePendingAi(item.id, {
          status: 'error',
          result: parsed,
          error:
            parsed.crisis && parsed.message
              ? parsed.message
              : isQuick
                ? 'No entendí el dictado. Revísalo y vuelve a intentarlo.'
                : 'No pudimos interpretarlo. Revísalo o usa Buscar.',
          attempts,
          claimed_at: undefined,
        });
        failed++;
      } else {
        await updatePendingAi(item.id, { status: 'ready', result: parsed, error: undefined, claimed_at: undefined });
        ready++;
      }
    } catch (err) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        await updatePendingAi(item.id, { status: 'pending', claimed_at: undefined }).catch(() => undefined);
        break;
      }
      const timedOut = (err as { name?: string } | null)?.name === 'AbortError';
      if (timedOut && attempts < AI_MAX_TIMEOUTS) {
        // La clave de idempotencia evita cobrar dos veces: se reintenta en la siguiente corrida.
        await updatePendingAi(item.id, { status: 'pending', attempts, claimed_at: undefined }).catch(() => undefined);
        continue;
      }
      processed++;
      failed++;
      await updatePendingAi(item.id, {
        status: 'error',
        error: timedOut
          ? 'El análisis tardó demasiado. Inténtalo de nuevo.'
          : err instanceof Error && err.message
            ? err.message
            : 'No se pudo analizar.',
        attempts,
        claimed_at: undefined,
      }).catch(() => undefined);
    }
  }
  return { processed, ready, failed };
}

/** Corrida que aún espera el candado: al empezar leerá toda la cola, así que quien llegue antes puede compartirla. */
let queued: { fetchFn: typeof fetch; run: Promise<{ sent: number; received: number }> } | null = null;

/** Corridas de esta pestaña que no han soltado el candado. */
let inFlight = 0;

/** Envía la cola en lotes de 50 y trae cambios. Lanza si la red o el servidor fallan (la cola se conserva). */
export function syncNow(fetchFn: typeof fetch = fetch): Promise<{ sent: number; received: number }> {
  if (queued?.fetchFn === fetchFn) return queued.run;
  const mine: { fetchFn: typeof fetch; run: Promise<{ sent: number; received: number }> } = { fetchFn, run: null! };
  const behind = inFlight++ > 0;
  const run = withSyncLock(async () => {
    if (queued === mine) queued = null;
    setSyncStatus({ state: 'syncing' });
    try {
      const r = await runSync(fetchFn);
      setSyncStatus({ state: 'idle', pending: await localDb.outbox.count().catch(() => 0), lastOkAt: Date.now() });
      // Health Connect (opt-in): lo que ya tiene nutrientes del servidor se publica. En la web no carga nada.
      if (typeof localStorage !== 'undefined' && localStorage.getItem('brazada.hc_write'))
        void import('../health-write').then((m) => m.pushToHealthConnect()).catch(() => undefined);
      return r;
    } catch (e) {
      const pending = await localDb.outbox.count().catch(() => 0);
      setSyncStatus({
        state: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error',
        pending,
      });
      throw e;
    }
  });
  // Fuera del candado: analizar una captura puede tardar y no debe retener los registros que siguen.
  mine.run = run
    .finally(() => {
      inFlight--;
      if (queued === mine) queued = null;
    })
    .then(async (r) => {
      await processPendingAi(fetchFn).catch(() => undefined);
      return r;
    });
  if (behind) queued = mine;
  return mine.run;
}

let timer: ReturnType<typeof setInterval> | undefined;
let running = false;
let failures = 0;
let blockedUntil = 0;

async function trySync(force = false) {
  if (running || (!force && Date.now() < blockedUntil)) return;
  running = true;
  try {
    await syncNow();
    failures = 0;
    blockedUntil = 0;
  } catch (e) {
    // 401 ya se maneja aparte; 429/5xx y fallos de red espaciados para no martillar al servidor.
    if (!(e instanceof SyncAuthError)) {
      failures++;
      blockedUntil = Date.now() + backoffMs(failures, e instanceof SyncHttpError ? e.retryAfterMs : null);
    }
  } finally {
    running = false;
  }
}

/** Al volver la red se reintenta ya, sin esperar el backoff. */
const onOnline = () => void trySync(true);
const onVisibility = () => {
  if (document.visibilityState === 'visible') void trySync();
};

/** Sincroniza al iniciar, al volver la red, al volver a primer plano y cada 60 s si hay pendientes. */
export function startAutoSync(): void {
  if (timer) return;
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisibility);
  timer = setInterval(async () => {
    const hasPending =
      (await localDb.outbox.count()) > 0 || (await localDb.pending_ai.where('status').equals('pending').count()) > 0;
    if (hasPending) void trySync();
  }, 60_000);
  void trySync();
}

export function stopAutoSync(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = undefined;
  if (typeof window !== 'undefined') window.removeEventListener('online', onOnline);
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
}
