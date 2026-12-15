import { env } from 'cloudflare:test';

const USER_TABLES = [
  'idempotency_keys', 'passkeys', 'webauthn_challenges', 'sessions', 'auth_codes', 'push_subscriptions', 'reminder_logs', 'weekly_review_logs', 'meal_reminders', 'profiles', 'body_metrics',
  'meal_items', 'meals', 'recipe_items', 'recipes', 'water_logs', 'portion_calibration', 'swim_sets', 'gym_sets', 'benchmarks',
  'workouts', 'wellness', 'daily_targets', 'tdee_estimates', 'ai_runs', 'suggestions', 'integrations', 'training_profiles', 'daily_steps', 'users',
];

/** El plugin de Vitest no aísla D1 entre tests: limpia datos de usuario, conserva catálogo global. */
export async function resetDb() {
  await env.DB.batch([
    ...USER_TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
    env.DB.prepare('DELETE FROM foods WHERE owner_user_id IS NOT NULL OR created_by IS NOT NULL'),
    env.DB.prepare('DELETE FROM exercises WHERE owner_user_id IS NOT NULL'),
  ]);
}
