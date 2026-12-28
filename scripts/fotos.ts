// Uso: npm run fotos -- <orden> [--local]
//  - sin orden (o con `ayuda`) solo muestra la ayuda
//  - pone o quita en R2 las órdenes de src/shared/photo-control.ts; el Worker las cumple en su siguiente vuelta
//  - lo que puede borrar fotos o cambiar muchas pide escribir una palabra en la terminal, sin opción para saltárselo
// Pasos completos en docs/respaldos.md.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { PHOTO_CONTROL, PHOTO_COPY_STATE_KEY } from '../src/shared/photo-control';
import type { PhotoCopyState } from '../src/shared/status';

/** Buckets de wrangler.jsonc: `PHOTOS` y `PHOTOS_COPY`. */
export const PHOTOS_BUCKET = 'brazada-fotos';
export const COPY_BUCKET = 'brazada-fotos-copia';
/** La copia corre cada hora: si la última es más vieja, algo falla y no conviene borrar ni recuperar. */
const COPY_FRESH_MS = 3 * 3_600_000;

export const HELP = `Órdenes para las fotos de Tali Fitness.

Uso: npm run fotos -- <orden> [--local]

  estado              Muestra la última copia y las órdenes puestas. No cambia nada.
  pausar              Detiene la limpieza de fotos sin registro. Hazlo ANTES de restaurar la base.
  reanudar            Quita la pausa. Pide confirmación.
  recuperar           Devuelve desde la copia las fotos que la base usa y faltan. Pide confirmación.
  cancelar-recuperar  Quita la orden de recuperar si aún no se cumple.
  forzar              La próxima limpieza BORRA las fotos sin registro aunque sean muchas. Pide confirmación.
  cancelar-forzar     Quita la orden de forzar si aún no se cumple.
  ayuda               Muestra esto.

  --local             Usa el almacén local de \`npm run dev\` en vez de producción.

La copia corre cada hora y la limpieza, a las 09:00 UTC. Guía: docs/respaldos.md`;

export type Store = {
  read(bucket: string, key: string): string | null;
  put(bucket: string, key: string): void;
  remove(bucket: string, key: string): void;
};
export type Deps = {
  store: Store;
  log: (line: string) => void;
  /** Pregunta en la terminal; `null` si no hay una persona que conteste. */
  ask: (question: string) => Promise<string | null>;
  now?: Date;
};

const COMMANDS = [
  'ayuda',
  'estado',
  'pausar',
  'reanudar',
  'recuperar',
  'cancelar-recuperar',
  'forzar',
  'cancelar-forzar',
] as const;
export type Command = (typeof COMMANDS)[number];

export function parseFotosArgs(argv: string[]): { command: Command; local: boolean } {
  const rest = argv.filter((a) => a !== '--local');
  if (rest.length === 0 || ['--help', '-h', 'help'].includes(rest[0]!)) return { command: 'ayuda', local: false };
  const [command, extra] = rest;
  if (!COMMANDS.includes(command as Command)) throw new Error(`Orden desconocida: ${command}. Usa «ayuda».`);
  if (extra !== undefined) throw new Error(`Sobra «${extra}»: se da una sola orden a la vez.`);
  return { command: command as Command, local: rest.length !== argv.length };
}

export async function runFotos(command: Command, { store, log, ask, now = new Date() }: Deps): Promise<void> {
  const has = (bucket: string, key: string) => store.read(bucket, key) !== null;
  const lastCopy = (): PhotoCopyState | null => {
    const raw = store.read(COPY_BUCKET, PHOTO_COPY_STATE_KEY);
    return raw === null ? null : (JSON.parse(raw) as PhotoCopyState);
  };
  const freshCopy = (): PhotoCopyState => {
    const last = lastCopy();
    if (!last) throw new Error(`No hay ninguna copia de las fotos en ${COPY_BUCKET}. No se cambió nada.`);
    // Una fecha ilegible da NaN y también se rechaza.
    if (!(now.getTime() - Date.parse(last.at) <= COPY_FRESH_MS))
      throw new Error(
        `La última copia es de ${last.at}, hace más de 3 horas. Revisa la copia primero. No se cambió nada.`,
      );
    return last;
  };
  const confirm = async (word: string) => {
    const answer = await ask(`Escribe ${word} para continuar: `);
    if (answer === null)
      throw new Error('Esta orden necesita que una persona confirme en la terminal. No se cambió nada.');
    if (answer.trim() !== word) throw new Error('Cancelado. No se cambió nada.');
  };

  switch (command) {
    case 'ayuda':
      log(HELP);
      return;

    case 'estado': {
      const last = lastCopy();
      log(
        last
          ? `Última copia: ${last.at} · ${last.total} fotos · faltan ${last.pending}`
          : `Última copia: ninguna (o el bucket ${COPY_BUCKET} no existe)`,
      );
      const on = (bucket: string, key: string) => (has(bucket, key) ? 'sí' : 'no');
      log(`Limpieza en pausa: ${on(PHOTOS_BUCKET, PHOTO_CONTROL.pause)}`);
      log(`Recuperar pendiente: ${on(COPY_BUCKET, PHOTO_CONTROL.restore)}`);
      log(`Forzar pendiente: ${on(PHOTOS_BUCKET, PHOTO_CONTROL.force)}`);
      return;
    }

    case 'pausar':
      store.put(PHOTOS_BUCKET, PHOTO_CONTROL.pause);
      log('Limpieza en pausa. La copia de cada hora sigue. Cuando termines: npm run fotos -- reanudar');
      return;

    case 'reanudar':
      if (!has(PHOTOS_BUCKET, PHOTO_CONTROL.pause)) return log('La limpieza no estaba en pausa. No se cambió nada.');
      if (has(COPY_BUCKET, PHOTO_CONTROL.restore))
        throw new Error('Todavía se están recuperando fotos. Espera a que «estado» diga que no. No se cambió nada.');
      log('La limpieza volverá a borrar, a las 09:00 UTC, las fotos sin registro con más de 24 horas.');
      if (has(PHOTOS_BUCKET, PHOTO_CONTROL.force)) log('OJO: también está puesto «forzar», así que no habrá freno.');
      await confirm('REANUDAR');
      store.remove(PHOTOS_BUCKET, PHOTO_CONTROL.pause);
      log('Pausa retirada.');
      return;

    case 'recuperar': {
      const last = freshCopy();
      log(`Se devolverán a ${PHOTOS_BUCKET} las fotos que la base usa y faltan (la copia tiene ${last.total}).`);
      log('No sobrescribe las que están ni devuelve las de cuentas eliminadas. Empieza en la próxima copia.');
      if (!has(PHOTOS_BUCKET, PHOTO_CONTROL.pause))
        log('OJO: la limpieza no está en pausa. Si vas a restaurar la base, cancela y usa antes «pausar».');
      await confirm('RECUPERAR');
      store.put(COPY_BUCKET, PHOTO_CONTROL.restore);
      log('Orden puesta. Revisa el avance con: npm run fotos -- estado');
      return;
    }

    case 'forzar': {
      if (has(PHOTOS_BUCKET, PHOTO_CONTROL.pause))
        throw new Error('La limpieza está en pausa: forzar no haría nada hasta reanudarla. No se cambió nada.');
      if (has(COPY_BUCKET, PHOTO_CONTROL.restore))
        throw new Error('Todavía se están recuperando fotos: no es momento de borrar. No se cambió nada.');
      const last = freshCopy();
      if (last.pending > 0)
        throw new Error(`A la copia le faltan ${last.pending} fotos. Espera a que termine. No se cambió nada.`);
      log(
        `La próxima limpieza BORRARÁ de ${PHOTOS_BUCKET} todas las fotos sin registro con más de 24 horas, sin freno.`,
      );
      log('Úsalo solo si ya comprobaste que la base está completa. Si está vacía o dañada, se borrarían todas.');
      log('Quedarán 27 días en la copia y después se pierden.');
      await confirm('BORRAR');
      store.put(PHOTOS_BUCKET, PHOTO_CONTROL.force);
      log('Orden puesta: vale para una sola limpieza (09:00 UTC). Para arrepentirte: npm run fotos -- cancelar-forzar');
      return;
    }

    case 'cancelar-forzar':
    case 'cancelar-recuperar': {
      const [bucket, key] =
        command === 'cancelar-forzar'
          ? ([PHOTOS_BUCKET, PHOTO_CONTROL.force] as const)
          : ([COPY_BUCKET, PHOTO_CONTROL.restore] as const);
      if (!has(bucket, key)) return log('Esa orden no estaba puesta. No se cambió nada.');
      store.remove(bucket, key);
      log('Orden retirada. Lo que ya se haya hecho no se deshace.');
      return;
    }
  }
}

/** R2 con wrangler, que corre con el mismo Node: en Windows `npx` no se puede lanzar sin una terminal. */
export function wranglerStore(local: boolean, extra: string[] = []): Store {
  const wrangler = (args: string[]) =>
    execFileSync(
      process.execPath,
      ['node_modules/wrangler/bin/wrangler.js', 'r2', 'object', ...args, local ? '--local' : '--remote', ...extra],
      { encoding: 'utf8', input: '', stdio: ['pipe', 'pipe', 'pipe'] },
    );
  return {
    read(bucket, key) {
      try {
        return wrangler(['get', `${bucket}/${key}`, '--pipe']);
      } catch (e) {
        const text = `${(e as { stderr?: string }).stderr ?? ''}`;
        // Solo esto significa «no está»; un fallo de red o de sesión no debe leerse como que la orden no existe.
        if (text.includes('The specified key does not exist')) return null;
        throw new Error(`No se pudo leer ${bucket}/${key}: ${text.trim() || (e as Error).message}`, { cause: e });
      }
    },
    put: (bucket, key) => void wrangler(['put', `${bucket}/${key}`, '--pipe']),
    remove: (bucket, key) => void wrangler(['delete', `${bucket}/${key}`]),
  };
}

async function askInTerminal(question: string): Promise<string | null> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return null;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { command, local } = parseFotosArgs(process.argv.slice(2));
    if (command !== 'ayuda') console.log(local ? '[almacén local]' : '[PRODUCCIÓN]');
    await runFotos(command, { store: wranglerStore(local), log: console.log, ask: askInTerminal });
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
