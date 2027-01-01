import { describe, expect, it } from 'vitest';
import { honestRationale } from '../../src/shared/workout-templates';

const fb = 'Texto de respaldo.';

describe('honestRationale', () => {
  it('descarta un entreno de ayer que no existió', () => {
    expect(honestRationale('Has entrenado bastante y ayer hiciste gimnasio.', fb, [])).toBe(fb);
    expect(honestRationale('Ayer nadaste fuerte, hoy suave.', fb, ['gym'])).toBe(fb);
    expect(honestRationale('Ayer hiciste pesas.', fb, ['swim'])).toBe(fb);
    expect(honestRationale('Como ayer entrenaste, hoy suave.', fb, [])).toBe(fb);
    expect(honestRationale('Ayer hiciste gimnasio y nadaste.', fb, ['gym'])).toBe(fb);
  });

  it('conserva lo que sí pasó y lo que no habla de ayer', () => {
    for (const [text, kinds] of [
      ['Ayer hiciste gimnasio, hoy toca nadar.', ['gym']],
      ['Ayer nadaste, hoy toca fuerza.', ['swim']],
      ['Hoy conviene algo suave de técnica.', []],
      ['Anteayer entrenaste duro.', []],
      ['Ayer descansaste, así que vienes fresco.', []],
      ['Ayer dormiste poco.', []],
      ['Ayer no hiciste nada.', []],
      ['Ayer no entrenaste.', []],
    ] as const) {
      expect(honestRationale(text, fb, kinds)).toBe(text);
    }
  });
});
