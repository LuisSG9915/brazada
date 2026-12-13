import { it, expect } from 'vitest';
import { estimateSeriesDuration, estimateSwimDuration } from '../../src/shared/swim';

it('estimateSwimDuration calcula duración y tiempo en movimiento según distancia, estilo y RPE', () => {
  expect(estimateSwimDuration({ distanceM: 250, stroke: 'crol', rpe: 5 })).toEqual({ durationMin: 8, movingMin: 6 });
  expect(estimateSwimDuration({ distanceM: 2000, stroke: 'crol', rpe: 7 })).toEqual({ durationMin: 54, movingMin: 41 });
});

it('estilos más lentos dan mayor duración que crol y esfuerzo alto da menor duración que suave', () => {
  const crol = estimateSwimDuration({ distanceM: 500, stroke: 'crol', rpe: 5 })!;
  const pecho = estimateSwimDuration({ distanceM: 500, stroke: 'pecho', rpe: 5 })!;
  const patada = estimateSwimDuration({ distanceM: 500, stroke: 'patada', rpe: 5 })!;
  expect(pecho.durationMin).toBeGreaterThan(crol.durationMin);
  expect(patada.durationMin).toBeGreaterThan(pecho.durationMin);

  const suave = estimateSwimDuration({ distanceM: 1000, stroke: 'crol', rpe: 3 })!;
  const muyDuro = estimateSwimDuration({ distanceM: 1000, stroke: 'crol', rpe: 9 })!;
  expect(muyDuro.durationMin).toBeLessThan(suave.durationMin);
});

it('estimateSwimDuration retorna null en distancia <= 0 o no finita, y al menos 1 min en distancias cortas', () => {
  expect(estimateSwimDuration({ distanceM: 0, stroke: 'crol', rpe: 5 })).toBeNull();
  expect(estimateSwimDuration({ distanceM: -50, stroke: 'crol', rpe: 5 })).toBeNull();
  expect(estimateSwimDuration({ distanceM: Number.NaN, stroke: 'crol', rpe: 5 })).toBeNull();
  expect(estimateSwimDuration({ distanceM: 25, stroke: 'crol', rpe: 5 })).toEqual({ durationMin: 1, movingMin: 1 });
});

it('estimateSeriesDuration calcula con descansos, salidas y sin descanso', () => {
  expect(estimateSeriesDuration([], 5)).toBeNull();
  expect(estimateSeriesDuration([{ reps: 0, distanceM: 100 }], 5)).toBeNull();

  // Con restS: 6×100 crol RPE 5 = 6*135s (810s) + 6*20s (120s) = 930s -> 16 min; moving = 14 min
  expect(estimateSeriesDuration([{ reps: 6, distanceM: 100, stroke: 'crol', restS: 20 }], 5)).toEqual({
    durationMin: 16,
    movingMin: 14,
  });

  // Con sendOffS: 6×100 con salida 160s = 960s -> 16 min; moving = 14 min
  expect(estimateSeriesDuration([{ reps: 6, distanceM: 100, stroke: 'crol', sendOffS: 160 }], 5)).toEqual({
    durationMin: 16,
    movingMin: 14,
  });

  // Sin descanso explícito usa moving / 0.75: 810 / 0.75 = 1080s -> 18 min
  expect(estimateSeriesDuration([{ reps: 6, distanceM: 100, stroke: 'crol' }], 5)).toEqual({
    durationMin: 18,
    movingMin: 14,
  });
});

it('usa cssPace100s opcional para derivar ritmo base y mantiene compatibilidad sin CSS', () => {
  const sinCss = estimateSwimDuration({ distanceM: 1000, stroke: 'crol', rpe: 5 })!;
  const conCssNull = estimateSwimDuration({ distanceM: 1000, stroke: 'crol', rpe: 5, cssPace100s: null })!;
  expect(conCssNull).toEqual(sinCss);

  // CSS rápido (95 s/100m -> aeróbico 103 s/100m) tarda menos que default (135 s/100m)
  const rapido = estimateSwimDuration({ distanceM: 1000, stroke: 'crol', rpe: 5, cssPace100s: 95 })!;
  const lento = estimateSwimDuration({ distanceM: 1000, stroke: 'crol', rpe: 5, cssPace100s: 150 })!;
  expect(rapido.movingMin).toBeLessThan(sinCss.movingMin);
  expect(lento.movingMin).toBeGreaterThan(sinCss.movingMin);

  // Mantiene proporción entre estilos también con CSS
  const pechoCss = estimateSwimDuration({ distanceM: 1000, stroke: 'pecho', rpe: 5, cssPace100s: 100 })!;
  const crolCss = estimateSwimDuration({ distanceM: 1000, stroke: 'crol', rpe: 5, cssPace100s: 100 })!;
  expect(pechoCss.movingMin).toBeGreaterThan(crolCss.movingMin);

  // estimateSeriesDuration con cssPace100s
  const seriesSinCss = estimateSeriesDuration([{ reps: 10, distanceM: 100, stroke: 'crol', restS: 15 }], 5)!;
  const seriesConCss = estimateSeriesDuration([{ reps: 10, distanceM: 100, stroke: 'crol', restS: 15 }], 5, 95)!;
  expect(seriesConCss.movingMin).toBeLessThan(seriesSinCss.movingMin);
  expect(seriesConCss.durationMin).toBeLessThan(seriesSinCss.durationMin);
});
