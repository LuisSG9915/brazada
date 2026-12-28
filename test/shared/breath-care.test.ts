import { expect, it } from 'vitest';
import * as care from '../../src/shared/breath/care';
import { BREATH_PATTERNS, boxPhases } from '../../src/shared/breath/patterns';
import { isNightHour } from '../../src/shared/breath/recommender';

it('lee las condiciones sin confundir datos dañados con ninguna condición', () => {
  const libre = { holds: 'libre', hideActivation: false };
  for (const raw of [undefined, null, '', '[]', '["lactancia"]', '["diabetes"]', []])
    expect(care.breathCareFrom(raw)).toEqual(libre);
  expect(care.breathCareFrom('["embarazo"]')).toEqual({ holds: 'evitar', hideActivation: true });
  expect(care.breathCareFrom('["hipertension"]')).toEqual({ holds: 'evitar', hideActivation: false });
  for (const raw of ['{mal', '{}', '"embarazo"', 7, '["Embarazo"]', [5]])
    expect(care.breathCareFrom(raw)).toEqual(care.CARE_UNREADABLE);
});

it('detecta y quita retenciones', () => {
  expect(care.hasHolds(BREATH_PATTERNS['478'].phases)).toBe(true);
  expect(care.hasHolds(BREATH_PATTERNS.suspiro.phases)).toBe(false);
  expect(care.withoutHolds(boxPhases(4))).toEqual([
    { type: 'inhale', ms: 4000 },
    { type: 'exhale', ms: 4000 },
  ]);
  // Sin la retención, 1.5 + 2 s queda por debajo del ciclo mínimo de 4 s.
  expect(
    care.withoutHolds([
      { type: 'inhale', ms: 1500 },
      { type: 'hold', ms: 4000 },
      { type: 'exhale', ms: 2000 },
    ]),
  ).toBeNull();
});

it('cambia la sugerencia solo cuando hace falta', () => {
  const s = { patternId: '478' as const, minutes: 3, trigger: 'night' as const, reason: 'x' };
  expect(care.careSuggestion(s, care.breathCareFrom(null))).toEqual(s);
  expect(care.careSuggestion(s, care.breathCareFrom('["embarazo"]'))).toEqual({ ...s, patternId: 'suave' });
  expect(care.careSuggestion(s, care.CARE_UNREADABLE).patternId).toBe('suave');
  expect(care.holdFreePattern('caja')).toBe('coherente');
  expect(care.holdFreePattern('suspiro')).toBe('suspiro');
});

it('no nombra la condición a quien la marcó ni inventa que marcó algo', () => {
  expect(care.holdNote('evitar')).not.toMatch(/embarazo|hipertensi/i);
  expect(care.swapNote('evitar')).toContain('por lo que marcaste en tu perfil');
  expect(care.swapNote('sin_dato')).not.toContain('perfil');
  expect(care.holdNote('sin_dato')).toBe(care.holdNote('libre'));
});

it('la noche va de 21:00 a 4:59', () => {
  expect([20, 21, 0, 4, 5].map(isNightHour)).toEqual([false, true, true, true, false]);
});

it('los ritmos nuevos con retención tienen equivalente', () => {
  expect(care.holdFreePattern('pausa_breve')).toBe('suave');
  expect(care.holdFreePattern('descanso_exhalar')).toBe('coherente');
});
