import { env } from 'cloudflare:test';
import { vi } from 'vitest';

const USER_TABLES = [
  'idempotency_keys',
  'pending_deletions',
  'client_errors',
  'feedback',
  'ux_counters',
  'ai_spend_daily',
  'auth_ip_requests',
  'passkeys',
  'webauthn_challenges',
  'sessions',
  'auth_codes',
  'push_subscriptions',
  'reminder_logs',
  'weekly_review_logs',
  'meal_reminders',
  'profiles',
  'body_metrics',
  'meal_items',
  'meals',
  'recipe_items',
  'recipes',
  'water_logs',
  'portion_calibration',
  'calibration_resets',
  'swim_sets',
  'gym_sets',
  'benchmarks',
  'workouts',
  'plans',
  'wellness',
  'day_status',
  'goals',
  'week_goals',
  'habit_logs',
  'habits',
  'routines',
  'progress_photos',
  'cycle_logs',
  'practice_logs',
  'medication_logs',
  'medications',
  'daily_targets',
  'tdee_estimates',
  'ai_runs',
  'suggestions',
  'integrations',
  'training_profiles',
  'daily_steps',
  'daily_energy',
  'users',
];

/** El plugin de Vitest no aísla D1 entre tests: limpia datos de usuario, conserva catálogo global. */
export async function resetDb() {
  await env.DB.batch([
    ...USER_TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
    env.DB.prepare('DELETE FROM auth_failures'),
    env.DB.prepare("UPDATE app_meta SET value = '1' WHERE key = 'sync_epoch'"),
    env.DB.prepare('DELETE FROM foods WHERE owner_user_id IS NOT NULL OR created_by IS NOT NULL'),
    env.DB.prepare('DELETE FROM exercises WHERE owner_user_id IS NOT NULL'),
  ]);
}

/** Marca días como completos (solo esos ajustan metas y TDEE). */
export async function markComplete(userId: string, ...dates: string[]) {
  await env.DB.batch(
    dates.map((d) =>
      env.DB.prepare(
        "INSERT OR REPLACE INTO day_status (id, user_id, local_date, updated_at) VALUES (?, ?, ?, '2026-01-01T00:00:00Z')",
      ).bind(`dia_${d}`, userId, d),
    ),
  );
}

/** IA falsa que devuelve siempre el mismo embedding. */
export function makeFakeAi(vec: number[] = [0.1, 0.2, 0.3]) {
  const run = vi.fn(async () => ({ data: [vec] }));
  return { run } as unknown as Ai & { run: ReturnType<typeof vi.fn> };
}

/** Índice falso de Vectorize con estas coincidencias. */
export function makeFakeIndex(matches: Array<{ id: string; score: number }>) {
  const query = vi.fn(async () => ({ count: matches.length, matches }));
  const upsert = vi.fn(async (vectors: unknown[]) => ({ count: vectors.length, ids: [] }));
  return { query, upsert } as unknown as VectorizeIndex & {
    query: ReturnType<typeof vi.fn>;
    upsert: ReturnType<typeof vi.fn>;
  };
}

/** Perfil con consentimiento de salud (updated_at muy viejo para no estorbar al last-write-wins de las pruebas). */
export function grantConsent(userId: string) {
  return env.DB.prepare(
    `INSERT INTO profiles (user_id, health_consent_at, health_consent_version, updated_at) VALUES (?, '2026-12-18T00:00:00Z', '2026-12-18', '2000-01-01T00:00:00Z')
     ON CONFLICT(user_id) DO UPDATE SET health_consent_at = excluded.health_consent_at, health_consent_version = excluded.health_consent_version`,
  ).bind(userId);
}
