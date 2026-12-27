import { describe, it, expect } from 'vitest';
import {
  BELL_SPECS,
  SOUNDSCAPE_IDS,
  SOUND,
  fillPinkNoise,
  phaseChimeSpec,
  soundTargets,
} from '../../src/shared/breath/sound';

describe('soundTargets: el sonido sigue al pulmón y respeta el paisaje sonoro', () => {
  it('sube de tono y abre el filtro al inhalar, y baja al exhalar', () => {
    const empty = soundTargets(0, 'inhale');
    const full = soundTargets(1, 'inhale');
    expect(full.rootHz).toBeGreaterThan(empty.rootHz);
    expect(full.noiseCutoffHz).toBeGreaterThan(empty.noiseCutoffHz);
    expect(full.noiseGain).toBeGreaterThan(empty.noiseGain);
    const mid = soundTargets(0.5, 'exhale');
    expect(mid.rootHz).toBeGreaterThan(empty.rootHz);
    expect(mid.rootHz).toBeLessThan(full.rootHz);
  });

  it('la subida de tono es leve (menos de un tono entero) y la quinta queda a 3:2', () => {
    const a = soundTargets(0, 'inhale');
    const b = soundTargets(1, 'inhale');
    expect(b.rootHz / a.rootHz).toBeLessThan(1.12);
    expect(a.fifthHz / a.rootHz).toBeCloseTo(1.5);
    expect(a.rootHz).toBe(SOUND.rootHz);
  });

  it('al retener se sostiene el armónico: la quinta suena más que al inhalar con el mismo nivel', () => {
    expect(soundTargets(1, 'hold').fifthGain).toBeGreaterThan(soundTargets(1, 'inhale').fifthGain);
    expect(soundTargets(0, 'hold').fifthGain).toBeGreaterThan(soundTargets(0, 'exhale').fifthGain);
  });

  it('el volumen se mantiene suave y acotado, y el nivel fuera de rango se recorta', () => {
    for (const l of [0, 0.3, 1]) {
      for (const t of ['inhale', 'inhale_topup', 'hold', 'exhale'] as const) {
        const s = soundTargets(l, t);
        expect(s.toneGain).toBeGreaterThan(0);
        expect(s.toneGain + s.fifthGain + s.noiseGain).toBeLessThan(0.3);
      }
    }
    expect(soundTargets(5, 'inhale')).toEqual(soundTargets(1, 'inhale'));
    expect(soundTargets(-2, 'inhale')).toEqual(soundTargets(0, 'inhale'));
    expect(soundTargets(Number.NaN, 'inhale')).toEqual(soundTargets(0, 'inhale'));
  });

  it('acorde elimina ruido rosa; campana y silencio ponen toda la cama continua en 0', () => {
    expect(SOUNDSCAPE_IDS).toEqual(['oleaje', 'acorde', 'campana', 'silencio']);
    const acorde = soundTargets(0.7, 'inhale', 'acorde');
    expect(acorde.toneGain).toBeGreaterThan(0);
    expect(acorde.noiseGain).toBe(0);
    for (const mode of ['campana', 'silencio'] as const) {
      const m = soundTargets(0.7, 'inhale', mode);
      expect(m.toneGain).toBe(0);
      expect(m.fifthGain).toBe(0);
      expect(m.noiseGain).toBe(0);
    }
  });

  it('phaseChimeSpec y BELL_SPECS definen timbres suaves y diferenciables por fase', () => {
    expect(BELL_SPECS.start.baseHz).not.toBe(BELL_SPECS.end.baseHz);
    const freqs = new Set<number>();
    for (const t of ['inhale', 'inhale_topup', 'hold', 'exhale'] as const) {
      const spec = phaseChimeSpec(t);
      const gainSum = spec.partials.reduce((sum, [, g]) => sum + g, 0);
      expect(gainSum).toBeLessThan(0.2);
      freqs.add(spec.baseHz);
    }
    expect(freqs.size).toBe(4);
    expect(phaseChimeSpec('inhale_topup').decayS).toBeLessThan(1);
  });
});

describe('fillPinkNoise', () => {
  const seeded = () => {
    let s = 12345;
    return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  };

  it('llena el búfer con ruido acotado a [-1, 1], no constante y de media cercana a 0', () => {
    const buf = new Float32Array(44100);
    fillPinkNoise(buf, seeded());
    let min = Infinity,
      max = -Infinity,
      sum = 0;
    for (const v of buf) {
      min = Math.min(min, v);
      max = Math.max(max, v);
      sum += v;
    }
    expect(min).toBeGreaterThanOrEqual(-1);
    expect(max).toBeLessThanOrEqual(1);
    expect(max - min).toBeGreaterThan(0.2);
    expect(Math.abs(sum / buf.length)).toBeLessThan(0.05);
  });

  it('es determinista con el mismo generador y cierra el bucle sin salto brusco', () => {
    const a = new Float32Array(8000);
    const b = new Float32Array(8000);
    fillPinkNoise(a, seeded());
    fillPinkNoise(b, seeded());
    expect(Array.from(a.slice(0, 50))).toEqual(Array.from(b.slice(0, 50)));
    expect(Math.abs(a[0])).toBeLessThan(0.05);
    expect(Math.abs(a[a.length - 1])).toBeLessThan(0.05);
  });
});
