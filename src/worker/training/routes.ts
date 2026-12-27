import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { scoped } from '../db/scoped';
import { defaultTrainingProfile, removeEquipment, type TrainingProfile } from '../../shared/training-profile';
import { trainingProfileInput } from '../../shared/training-profile-schema';

export const trainingRoutes = new Hono<AppEnv>();

type Row = {
  activities: string;
  equipment: string;
  week: string;
  onboarding_state: TrainingProfile['onboarding_state'];
  updated_at: string;
};

export async function loadTrainingProfile(db: D1Database, userId: string): Promise<TrainingProfile | null> {
  const row = await scoped(db, userId).first<Row>(
    'SELECT activities, equipment, week, onboarding_state, updated_at FROM training_profiles WHERE user_id = :uid',
  );
  if (!row) return null;
  return {
    activities: JSON.parse(row.activities),
    equipment: JSON.parse(row.equipment),
    week: JSON.parse(row.week),
    onboarding_state: row.onboarding_state,
    updated_at: row.updated_at,
  };
}

async function save(db: D1Database, userId: string, p: Omit<TrainingProfile, 'updated_at'>): Promise<TrainingProfile> {
  const updated_at = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO training_profiles (user_id, activities, equipment, week, onboarding_state, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET activities = excluded.activities, equipment = excluded.equipment,
         week = excluded.week, onboarding_state = excluded.onboarding_state, updated_at = excluded.updated_at`,
    )
    .bind(
      userId,
      JSON.stringify(p.activities),
      JSON.stringify(p.equipment),
      JSON.stringify(p.week),
      p.onboarding_state,
      updated_at,
    )
    .run();
  return { ...p, updated_at };
}

trainingRoutes.get('/', async (c) => {
  const p = await loadTrainingProfile(c.env.DB, c.var.userId);
  return c.json(p ?? { ...defaultTrainingProfile(), updated_at: null });
});

trainingRoutes.put('/', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = trainingProfileInput.safeParse(body);
  if (!parsed.success) return c.json({ error: 'datos_invalidos' }, 400);
  return c.json(await save(c.env.DB, c.var.userId, parsed.data));
});

const removeInput = z.object({
  place: z.enum(['natacion', 'gimnasio', 'casa']),
  item: z.string().min(1),
});

trainingRoutes.post('/remove-equipment', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = removeInput.safeParse(body);
  if (!parsed.success) return c.json({ error: 'datos_invalidos' }, 400);
  const current = (await loadTrainingProfile(c.env.DB, c.var.userId)) ?? {
    ...defaultTrainingProfile(),
    updated_at: '',
  };
  const next = removeEquipment(current, parsed.data.place, parsed.data.item);
  const { updated_at: _u, ...rest } = next;
  return c.json(await save(c.env.DB, c.var.userId, rest));
});
