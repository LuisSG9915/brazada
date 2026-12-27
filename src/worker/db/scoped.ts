export const SYNC_TABLES = [
  'meals',
  'meal_items',
  'recipes',
  'recipe_items',
  'water_logs',
  'workouts',
  'swim_sets',
  'gym_sets',
  'wellness',
  'body_metrics',
  'profiles',
  'plans',
  'cycle_logs',
  'practice_logs',
  'medications',
  'medication_logs',
  'day_status',
  'goals',
  'week_goals',
  'habits',
  'habit_logs',
  'routines',
] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];

/**
 * Acceso a D1 que obliga a filtrar por usuario: todo SQL debe contener `:uid`.
 * `:uid` y `?` se pueden mezclar; los `?` toman los parámetros posicionales en orden.
 */
export type Scoped = {
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
  first<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | null>;
  run(sql: string, ...params: unknown[]): Promise<D1Result>;
  stmt(sql: string, ...params: unknown[]): D1PreparedStatement;
};

export function scoped(db: D1Database, userId: string): Scoped {
  const prepare = (sql: string, params: unknown[]): D1PreparedStatement => {
    if (!sql.includes(':uid')) throw new Error('consulta sin :uid');
    const bound: unknown[] = [];
    let next = 0;
    const text = sql.replace(/:uid\b|\?/g, (m) => {
      bound.push(m === '?' ? params[next++] : userId);
      return '?';
    });
    if (next !== params.length) throw new Error(`parámetros: esperaba ${next}, recibí ${params.length}`);
    return db.prepare(text).bind(...bound);
  };
  return {
    async all<T>(sql: string, ...params: unknown[]) {
      return (await prepare(sql, params).all<T>()).results;
    },
    async first<T>(sql: string, ...params: unknown[]) {
      return prepare(sql, params).first<T>();
    },
    run: (sql, ...params) => prepare(sql, params).run(),
    stmt: (sql, ...params) => prepare(sql, params),
  };
}
