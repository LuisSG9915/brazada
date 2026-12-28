import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from './env';

/** Tope global por hora: protege la base de un cliente que dispare errores en bucle. */
const MAX_PER_HOUR = 300;
export const CLIENT_ERRORS_RETENTION_DAYS = 30;

const body = z.object({
  message: z.string().max(2000),
  route: z.string().max(200),
  stack: z.string().max(4000).optional(),
  app: z.string().max(40).optional(),
});

/** Quita lo que pudiera identificar o ser dato de salud dentro de un mensaje de error: correos, números largos, rutas con ids. */
export function scrubError(text: string, max: number): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[correo]')
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, '[id]')
    .replace(/\b[0-9A-HJKMNP-TV-Z]{26}\b/g, '[id]')
    .replace(/\d{4,}/g, '[n]')
    .replace(/\?[^\s)"']*/g, '')
    .slice(0, max);
}

/** Valor de `app` en los errores del propio servidor. */
export const SERVER_APP = 'servidor';

async function insertError(
  db: D1Database,
  d: { route: string; message: string; stack?: string; app?: string },
): Promise<void> {
  const since = new Date(Date.now() - 3_600_000).toISOString();
  const n = await db.prepare('SELECT COUNT(*) AS n FROM client_errors WHERE at > ?').bind(since).first<{ n: number }>();
  if ((n?.n ?? 0) >= MAX_PER_HOUR) return;
  await db
    .prepare('INSERT INTO client_errors (id, at, route, message, stack, app) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(
      crypto.randomUUID(),
      new Date().toISOString(),
      scrubError(d.route, 80),
      scrubError(d.message, 300),
      d.stack ? scrubError(d.stack, 1500) : null,
      d.app ?? null,
    )
    .run();
}

/** Guarda una falla del servidor o de una tarea programada (`where`). Nunca lanza: puede que la base sea lo que falla. */
export async function recordServerError(db: D1Database, where: string, err: unknown): Promise<void> {
  try {
    const e = err instanceof Error ? err : new Error(String(err));
    // El mensaje de estos errores cita el texto recibido, que puede ser de la persona: queda solo el tipo y la pila.
    const quotes = e.name === 'SyntaxError' || e.name.endsWith('ZodError');
    const at = e.stack?.search(/\n\s+at /) ?? -1;
    const stack = quotes ? (at >= 0 ? e.stack!.slice(at + 1) : undefined) : e.stack;
    await insertError(db, { route: where, message: (!quotes && e.message) || e.name, stack, app: SERVER_APP });
  } catch (e) {
    console.error('no se pudo guardar la falla', where, e);
  }
}

export const clientErrorRoutes = new Hono<AppEnv>();

/** Requiere sesión (no es público) pero no guarda quién fue. */
clientErrorRoutes.post('/', async (c) => {
  const parsed = body.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'datos_invalidos' }, 400);
  // `servidor` lo pone solo el servidor.
  await insertError(c.env.DB, { ...parsed.data, app: parsed.data.app === SERVER_APP ? undefined : parsed.data.app });
  return c.body(null, 204);
});
