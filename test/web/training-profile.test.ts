import { afterEach, expect, it, vi } from 'vitest';
import { defaultTrainingProfile, type TrainingProfile } from '../../src/shared/training-profile';
import { cachedTrainingProfile, saveHomeGear, saveTrainingProfile } from '../../src/web/training-profile';

const detail = {
  bench: 'plano' as const,
  extras: [],
  dumbbells: { fixed: [{ kg: 5, count: 2 as const }], adjustable: null },
  kettlebells: { fixed: [], adjustable: null },
};
const base = defaultTrainingProfile();
const saved: TrainingProfile = {
  ...base,
  updated_at: '2026-12-27T00:00:00Z',
  equipment: { ...base.equipment, casa: ['mancuernas'], casa_detalle: detail },
};
const stub = () => {
  const f = vi.fn(async (..._a: unknown[]) => new Response(JSON.stringify(saved), { status: 200 }));
  vi.stubGlobal('fetch', f);
  return f;
};
const sent = (f: ReturnType<typeof stub>) => JSON.parse((f.mock.calls[0]![1] as RequestInit).body as string);

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('guardar el perfil no manda el inventario: una copia vieja no lo revierte', async () => {
  const f = stub();
  await saveTrainingProfile(saved);
  expect(sent(f).equipment.casa).toEqual(['mancuernas']);
  expect(sent(f).equipment).not.toHaveProperty('casa_detalle');
  expect(cachedTrainingProfile()!.equipment.casa_detalle).toEqual(detail);
});

it('guardar el inventario actualiza la copia del teléfono', async () => {
  const f = stub();
  await saveHomeGear({ casa: ['mancuernas'], casa_detalle: detail });
  expect(String(f.mock.calls[0]![0])).toContain('/api/training-profile/home-gear');
  expect(sent(f)).toEqual({ casa: ['mancuernas'], casa_detalle: detail });
  expect(cachedTrainingProfile()!.equipment.casa_detalle).toEqual(detail);
});

it('dice si no se tocó el equipo de casa, para que el servidor conserve el suyo', async () => {
  localStorage.setItem('brazada.training_profile', JSON.stringify(saved));
  let f = stub();
  await saveTrainingProfile(saved);
  expect(sent(f).keep_home).toBe(true);
  f = stub();
  await saveTrainingProfile({ ...saved, equipment: { ...saved.equipment, casa: ['ligas'] } });
  expect(sent(f).keep_home).toBeUndefined();
  expect(sent(f).equipment.casa).toEqual(['ligas']);
});
