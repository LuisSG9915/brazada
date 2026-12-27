import { env } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';

type Migration = { name: string; queries: string[] };
const migrations = (env as unknown as { TEST_MIGRATIONS: Migration[] }).TEST_MIGRATIONS;
const find = (prefix: string) => {
  const m = migrations.find((x) => x.name.startsWith(prefix));
  if (!m) throw new Error(`falta la migración ${prefix}`);
  return m;
};
const run = (m: Migration) => env.DB.batch(m.queries.map((q) => env.DB.prepare(q)));

const T = '2026-12-10T00:00:00.000Z';
const legacy = (
  id: string,
  user: string,
  kind: string,
  pattern: string,
  minutes: number,
  extra: { deleted?: string; synced?: string } = {},
) =>
  env.DB.prepare(
    'INSERT INTO practice_logs (id,user_id,local_date,kind,pattern,minutes,logged_at,updated_at,deleted_at,synced_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
  ).bind(id, user, '2026-12-10', kind, pattern, minutes, T, T, extra.deleted ?? null, extra.synced ?? null);

/** Deja `practice_logs` con la forma de 0035 (antes de 0043), con datos reales, y aplica 0043. */
async function migrateOverLegacyData() {
  await env.DB.prepare('DROP TABLE practice_logs').run();
  await run(find('0035'));
  await env.DB.batch([
    legacy('a', 'u1', 'respiracion', 'caja', 3, { synced: T }),
    legacy('b', 'u1', 'respiracion', '478', 5),
    legacy('c', 'u2', 'respiracion', 'suave', 1.5, { synced: T }),
    legacy('d', 'u2', 'descanso', 'suave', 10, { deleted: T }),
  ]);
  // El CHECK viejo sigue activo antes de migrar.
  await expect(legacy('x', 'u1', 'respiracion', 'suspiro', 2).run()).rejects.toThrow();
  await run(find('0043'));
}

describe('migración 0043_practice_v2', () => {
  it('conserva intactas las filas caja, 478 y suave, tombstones y synced_at; campos nuevos en NULL', async () => {
    await migrateOverLegacyData();
    const { results } = await env.DB.prepare('SELECT * FROM practice_logs ORDER BY id').all<Record<string, unknown>>();
    expect(results.map((r) => [r.id, r.user_id, r.kind, r.pattern, r.minutes, r.deleted_at, r.synced_at])).toEqual([
      ['a', 'u1', 'respiracion', 'caja', 3, null, T],
      ['b', 'u1', 'respiracion', '478', 5, null, null],
      ['c', 'u2', 'respiracion', 'suave', 1.5, null, T],
      ['d', 'u2', 'descanso', 'suave', 10, T, null],
    ]);
    for (const r of results) {
      expect(r.local_date).toBe('2026-12-10');
      expect(r.logged_at).toBe(T);
      expect(r.updated_at).toBe(T);
      for (const col of [
        'duration_sec',
        'cycles',
        'rate_guided',
        'mood_before',
        'mood_after',
        'trigger_context',
        'custom_phases',
      ]) {
        expect(r[col], col).toBeNull();
      }
    }
  });

  it('recrea los índices y no deja la tabla temporal', async () => {
    await migrateOverLegacyData();
    const { results } = await env.DB.prepare(
      "SELECT name, tbl_name FROM sqlite_master WHERE tbl_name LIKE 'practice_logs%' OR name LIKE 'practice_logs%' ORDER BY name",
    ).all<{ name: string; tbl_name: string }>();
    const names = results.map((r) => r.name);
    expect(names).toContain('practice_logs_user_date');
    expect(names).toContain('practice_logs_sync');
    expect(results.every((r) => r.tbl_name === 'practice_logs')).toBe(true);
    expect(names).not.toContain('practice_logs_new');
  });

  it('admite los patrones y campos nuevos, y las filas viejas siguen actualizables', async () => {
    await migrateOverLegacyData();
    await env.DB.prepare(
      `INSERT INTO practice_logs (id,user_id,local_date,kind,pattern,minutes,duration_sec,cycles,rate_guided,mood_before,mood_after,trigger_context,custom_phases,logged_at,updated_at)
       VALUES ('n1','u1','2026-12-19','respiracion','libre',2,120,12,6,4,2,'sos',?, ?, ?)`,
    )
      .bind('[{"type":"inhale","ms":4000},{"type":"exhale","ms":6000}]', T, T)
      .run();
    await env.DB.prepare(
      "INSERT INTO practice_logs (id,user_id,local_date,kind,pattern,minutes,logged_at,updated_at) VALUES ('n2','u1','2026-12-19','pausa','suspiro',1,?,?)",
    )
      .bind(T, T)
      .run();
    await env.DB.prepare("UPDATE practice_logs SET mood_after = 3 WHERE id = 'a'").run();
    expect(await env.DB.prepare("SELECT mood_after FROM practice_logs WHERE id='a'").first()).toEqual({
      mood_after: 3,
    });
  });

  it('los CHECK nuevos rechazan valores fuera de cota', async () => {
    await migrateOverLegacyData();
    const ins = (cols: string, vals: unknown[]) =>
      env.DB.prepare(
        `INSERT INTO practice_logs (id,user_id,local_date,logged_at,updated_at,minutes,${cols}) VALUES ('z','u1','2026-12-19',?,?,1,${vals.map(() => '?').join(',')})`,
      )
        .bind(T, T, ...vals)
        .run();
    await expect(ins('kind,pattern', ['meditacion', 'caja'])).rejects.toThrow();
    await expect(ins('kind,pattern', ['respiracion', ''])).rejects.toThrow();
    await expect(ins('kind,pattern', ['respiracion', 'x'.repeat(33)])).rejects.toThrow();
    await expect(ins('kind,pattern,mood_after', ['respiracion', 'caja', 6])).rejects.toThrow();
    await expect(ins('kind,pattern,mood_before', ['respiracion', 'caja', 0])).rejects.toThrow();
    await expect(ins('kind,pattern,duration_sec', ['respiracion', 'caja', 3601])).rejects.toThrow();
    await expect(ins('kind,pattern,cycles', ['respiracion', 'caja', 1001])).rejects.toThrow();
    await expect(ins('kind,pattern,rate_guided', ['respiracion', 'caja', 31])).rejects.toThrow();
    await expect(ins('kind,pattern,trigger_context', ['respiracion', 'caja', 'otro'])).rejects.toThrow();
    await expect(ins('kind,pattern,custom_phases', ['respiracion', 'libre', 'x'.repeat(501)])).rejects.toThrow();
    await expect(ins('kind,pattern', ['respiracion', 'caja'])).resolves.toBeDefined();
  });

  it('es el último paso de esquema: 0043 queda después de 0042', () => {
    const names = migrations.map((m) => m.name);
    expect(names.indexOf(find('0043').name)).toBeGreaterThan(names.indexOf(find('0042').name));
  });
});
