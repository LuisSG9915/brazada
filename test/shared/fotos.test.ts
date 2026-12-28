import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { COPY_BUCKET, PHOTOS_BUCKET, parseFotosArgs, runFotos, type Command } from '../../scripts/fotos';
import { PHOTO_CONTROL, PHOTO_COPY_STATE_KEY } from '../../src/shared/photo-control';

const NOW = new Date('2026-12-28T12:00:00Z');
const PAUSE = `${PHOTOS_BUCKET}/${PHOTO_CONTROL.pause}`;
const FORCE = `${PHOTOS_BUCKET}/${PHOTO_CONTROL.force}`;
const RESTORE = `${COPY_BUCKET}/${PHOTO_CONTROL.restore}`;
const STATE = `${COPY_BUCKET}/${PHOTO_COPY_STATE_KEY}`;

let r2: Map<string, string>;
let writes: string[];
let out: string[];
const copyAt = (at: string, pending = 0) => r2.set(STATE, JSON.stringify({ at, total: 40, pending }));
const run = (command: Command, answer: string | null = null) =>
  runFotos(command, {
    now: NOW,
    log: (l) => out.push(l),
    ask: async () => answer,
    store: {
      read: (b, k) => r2.get(`${b}/${k}`) ?? null,
      put: (b, k) => {
        writes.push(`put ${b}/${k}`);
        r2.set(`${b}/${k}`, '');
      },
      remove: (b, k) => {
        writes.push(`remove ${b}/${k}`);
        r2.delete(`${b}/${k}`);
      },
    },
  });

beforeEach(() => {
  r2 = new Map();
  writes = [];
  out = [];
  copyAt('2026-12-28T11:00:00Z');
});

describe('npm run fotos', () => {
  it('usa los mismos buckets que wrangler.jsonc', () => {
    const cfg = readFileSync('wrangler.jsonc', 'utf8');
    expect(cfg).toContain(`{ "binding": "PHOTOS", "bucket_name": "${PHOTOS_BUCKET}" }`);
    expect(cfg).toContain(`{ "binding": "PHOTOS_COPY", "bucket_name": "${COPY_BUCKET}" }`);
  });

  it('sin orden muestra la ayuda y rechaza lo que no conoce', () => {
    expect(parseFotosArgs([]).command).toBe('ayuda');
    expect(parseFotosArgs(['--help']).command).toBe('ayuda');
    expect(parseFotosArgs(['estado', '--local'])).toEqual({ command: 'estado', local: true });
    expect(parseFotosArgs(['forzar'])).toEqual({ command: 'forzar', local: false });
    expect(() => parseFotosArgs(['borrar'])).toThrow(/desconocida/);
    expect(() => parseFotosArgs(['forzar', '--si'])).toThrow(/Sobra/);
  });

  it('ayuda y estado no escriben nada', async () => {
    await run('ayuda');
    await run('estado');
    expect(writes).toEqual([]);
    expect(out.join('\n')).toContain('40 fotos');
  });

  it('pausar no pide nada; reanudar sí', async () => {
    await run('pausar');
    expect(r2.has(PAUSE)).toBe(true);
    await expect(run('reanudar', 'no')).rejects.toThrow(/Cancelado/);
    expect(r2.has(PAUSE)).toBe(true);
    await run('reanudar', 'REANUDAR');
    expect(r2.has(PAUSE)).toBe(false);
  });

  it('no reanuda mientras se recuperan fotos', async () => {
    r2.set(PAUSE, '');
    r2.set(RESTORE, '');
    await expect(run('reanudar', 'REANUDAR')).rejects.toThrow(/recuperando/);
    expect(writes).toEqual([]);
  });

  it.each([
    ['forzar', 'BORRAR', FORCE],
    ['recuperar', 'RECUPERAR', RESTORE],
  ] as const)('%s exige la palabra exacta y una persona en la terminal', async (command, word, key) => {
    await expect(run(command, null)).rejects.toThrow(/persona/);
    await expect(run(command, '')).rejects.toThrow(/Cancelado/);
    await expect(run(command, 'si')).rejects.toThrow(/Cancelado/);
    await expect(run(command, word.toLowerCase())).rejects.toThrow(/Cancelado/);
    expect(writes).toEqual([]);
    await run(command, word);
    expect(writes).toEqual([`put ${key}`]);
  });

  it.each(['forzar', 'recuperar'] as const)('%s no sigue sin una copia reciente', async (command) => {
    const word = command === 'forzar' ? 'BORRAR' : 'RECUPERAR';
    copyAt('2026-12-28T08:00:00Z');
    await expect(run(command, word)).rejects.toThrow(/más de 3 horas/);
    copyAt('ilegible');
    await expect(run(command, word)).rejects.toThrow(/más de 3 horas/);
    r2.delete(STATE);
    await expect(run(command, word)).rejects.toThrow(/No hay ninguna copia/);
    expect(writes).toEqual([]);
  });

  it('forzar se niega con la copia incompleta, en pausa o recuperando', async () => {
    copyAt('2026-12-28T11:00:00Z', 3);
    await expect(run('forzar', 'BORRAR')).rejects.toThrow(/faltan 3/);
    copyAt('2026-12-28T11:00:00Z');
    r2.set(PAUSE, '');
    await expect(run('forzar', 'BORRAR')).rejects.toThrow(/en pausa/);
    r2.delete(PAUSE);
    r2.set(RESTORE, '');
    await expect(run('forzar', 'BORRAR')).rejects.toThrow(/recuperando/);
    expect(writes).toEqual([]);
  });

  it('cancelar quita solo su orden', async () => {
    r2.set(FORCE, '');
    r2.set(RESTORE, '');
    await run('cancelar-forzar');
    expect([r2.has(FORCE), r2.has(RESTORE)]).toEqual([false, true]);
    await run('cancelar-recuperar');
    expect(r2.has(RESTORE)).toBe(false);
    await run('cancelar-forzar');
    expect(writes).toHaveLength(2);
  });
});
