import { expect, it } from 'vitest';
import { durationError, measuresError, validReps } from '../../src/shared/workout-limits';
import { workoutSchema } from '../../src/shared/entities';
import { possibleSendOffS } from '../../src/shared/swim';
import { scaleSwimTemplate, SWIM_TEMPLATES } from '../../src/shared/workout-templates';

it('duración, repeticiones y medidas: lo que el servidor rechazaría se dice antes', () => {
  expect(durationError(45)).toBe('');
  expect(durationError(0)).not.toBe('');
  expect(durationError(1441)).toContain('1440');
  expect([1, 1000].every(validReps)).toBe(true);
  expect([0, 8.5, 1001, NaN].some(validReps)).toBe(false);
  expect(measuresError({ hr: 140, swolf: 42, kcal: 300, meters: 1500 })).toBe('');
  expect(measuresError({ hr: null, swolf: null, kcal: null })).toBe('');
  for (const bad of [{ hr: 300 }, { hr: 72.5 }, { swolf: 201 }, { kcal: 20_000 }, { meters: 600_000 }])
    expect(measuresError(bad)).not.toBe('');
  const { avg_hr, swolf, kcal_device } = workoutSchema.shape;
  expect([avg_hr.safeParse(250), swolf.safeParse(200), kcal_device.safeParse(15_000)].every((r) => r.success)).toBe(
    true,
  );
});

it('una salida que no da tiempo de nadar la distancia se descarta', () => {
  expect(possibleSendOffS(60, 100, 'crol', 110)).toBeNull();
  expect(possibleSendOffS(130, 100, 'crol', 110)).toBe(130);
  expect(possibleSendOffS(60, 100, 'crol')).toBeNull();
  expect(possibleSendOffS(null, 100)).toBeNull();
});

it('la sesión de alberca cabe en el tiempo pedido aunque la persona nade distancias largas', () => {
  for (const tpl of SWIM_TEMPLATES) {
    const w = scaleSwimTemplate(tpl, {
      poolLengthM: 25,
      durationMin: 60,
      constraints: { codes: [], volume_factor: 1, rpe_max: 8 } as never,
      medianSwimM: 3000,
    });
    expect(w.estimated_duration_min).toBeLessThanOrEqual(75);
  }
});
