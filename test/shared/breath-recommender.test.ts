import { describe, it, expect } from 'vitest';
import { recommend, breathHref, SOS, type RecommenderInput } from '../../src/shared/breath/recommender';
import { BREATH_PATTERNS } from '../../src/shared/breath/patterns';

const base: RecommenderInput = {
  hour: 15,
  minutesSinceWorkout: null,
  sleepH: 7.5,
  mood: 4,
  stress: 3,
  energyLevel: 'normal',
};
const r = (over: Partial<RecommenderInput> = {}) => recommend({ ...base, ...over });

describe('recommend: reglas por contexto', () => {
  it('tensión (estrés alto) → SOS: suspiro fisiológico de 90 s', () => {
    expect(r({ stress: 6 })).toMatchObject({ patternId: 'suspiro', minutes: 1.5, trigger: 'sos' });
    expect(r({ stress: 7 }).trigger).toBe('sos');
    expect(r({ stress: 5 }).trigger).not.toBe('sos');
  });

  it('ánimo bajo (≤ 2) → SOS y además muestra el apoyo (línea de recursos)', () => {
    expect(r({ mood: 2 })).toMatchObject({ patternId: 'suspiro', trigger: 'sos', showSupport: true });
    expect(r({ mood: 1 }).showSupport).toBe(true);
    expect(r({ mood: 3 }).trigger).not.toBe('sos');
    expect(r({ stress: 7 }).showSupport).toBe(false); // solo estrés: sin línea de crisis
  });

  it('justo después de entrenar → bajar 3-0-6, 3 min; fuera de la ventana de 90 min ya no', () => {
    expect(r({ minutesSinceWorkout: 10 })).toMatchObject({ patternId: 'bajar', minutes: 3, trigger: 'post_workout' });
    expect(r({ minutesSinceWorkout: 0 }).trigger).toBe('post_workout');
    expect(r({ minutesSinceWorkout: 90 }).trigger).toBe('post_workout');
    expect(r({ minutesSinceWorkout: 91 }).trigger).not.toBe('post_workout');
    expect(r({ minutesSinceWorkout: -5 }).trigger).not.toBe('post_workout'); // entreno en curso
  });

  it('noche (21:00–04:59) → 4-7-8 con origen night', () => {
    for (const hour of [21, 23, 0, 4]) expect(r({ hour })).toMatchObject({ patternId: '478', trigger: 'night' });
    expect(r({ hour: 20 }).trigger).not.toBe('night');
    expect(r({ hour: 5 }).trigger).not.toBe('night');
  });

  it('mañana/mediodía tras dormir poco (< 6 h) → coherente 5 min con origen sleep', () => {
    expect(r({ hour: 8, sleepH: 5 })).toMatchObject({ patternId: 'coherente', minutes: 5, trigger: 'sleep' });
    expect(r({ hour: 13, sleepH: 5.9 }).trigger).toBe('sleep');
    expect(r({ hour: 8, sleepH: 6 }).trigger).not.toBe('sleep');
    expect(r({ hour: 16, sleepH: 4 }).trigger).not.toBe('sleep');
  });

  it('0 h de sueño es dato sin sincronizar, no «dormiste poco»', () => {
    expect(r({ hour: 8, sleepH: 0 }).trigger).toBe('manual');
    expect(r({ hour: 8, sleepH: 0.5 }).trigger).toBe('sleep');
  });

  it('energía baja → suave 3 min', () => {
    expect(r({ energyLevel: 'baja' })).toMatchObject({ patternId: 'suave', minutes: 3, trigger: 'manual' });
  });

  it('sin señales → coherente 5 min manual', () => {
    expect(r()).toMatchObject({ patternId: 'coherente', minutes: 5, trigger: 'manual' });
  });

  it('prioridad: tensión > entreno > noche > sueño corto > energía baja', () => {
    expect(r({ stress: 6, minutesSinceWorkout: 5, hour: 22 }).trigger).toBe('sos');
    expect(r({ minutesSinceWorkout: 5, hour: 22 }).trigger).toBe('post_workout');
    expect(r({ hour: 22, sleepH: 4, energyLevel: 'baja' }).trigger).toBe('night');
    expect(r({ hour: 8, sleepH: 4, energyLevel: 'baja' }).trigger).toBe('sleep');
  });

  it('datos faltantes o fuera de rango no rompen ni disparan reglas', () => {
    const none = r({ sleepH: null, mood: null, stress: null, energyLevel: null });
    expect(none.trigger).toBe('manual');
    expect(r({ mood: 0, stress: 99, hour: Number.NaN }).trigger).toBe('manual');
    expect(r({ minutesSinceWorkout: Number.NaN }).trigger).toBe('manual');
  });

  it('siempre devuelve un patrón del catálogo, permitido a menores, con motivo y sin promesas médicas', () => {
    for (const hour of [0, 6, 12, 18, 22]) {
      for (const over of [
        {},
        { stress: 7 },
        { mood: 1 },
        { minutesSinceWorkout: 20 },
        { sleepH: 3 },
        { energyLevel: 'baja' as const },
      ]) {
        const s = r({ hour, ...over });
        expect(BREATH_PATTERNS[s.patternId].minorAllowed).toBe(true);
        expect(BREATH_PATTERNS[s.patternId].optIn).toBeFalsy(); // la activación solo se elige a mano
        expect(s.reason.length).toBeGreaterThan(10);
        expect(s.reason).not.toMatch(/cura|trata|diagn|ansiedad|depresi/i);
        expect(s.minutes).toBeGreaterThan(0);
      }
    }
  });
});

describe('SOS y enlaces', () => {
  it('SOS es suspiro de 90 s y sus ciclos cuadran exactos', () => {
    expect(SOS).toEqual({ patternId: 'suspiro', minutes: 1.5, trigger: 'sos' });
    const cycle = BREATH_PATTERNS.suspiro.phases.reduce((s, p) => s + p.ms, 0);
    expect((SOS.minutes * 60_000) % cycle).toBe(0);
  });

  it('breathHref arma el enlace; go=1 solo con SOS (arranque directo)', () => {
    expect(breathHref(SOS)).toBe('/respiracion?p=suspiro&t=sos&m=1.5&go=1');
    expect(breathHref({ patternId: 'bajar', minutes: 3, trigger: 'post_workout' })).toBe(
      '/respiracion?p=bajar&t=post_workout&m=3',
    );
    expect(breathHref(SOS, '?demo=1')).toBe('/respiracion?p=suspiro&t=sos&m=1.5&go=1&demo=1');
  });
});
