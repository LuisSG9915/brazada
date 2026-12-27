import { EMPTY_GEAR, resolveGear, type HomeGear, type ResolvedGear } from '../../src/shared/home-gear';
import { defaultTrainingProfile } from '../../src/shared/training-profile';

/** Mancuernas fijas: `[kg, cuántas]`. */
export const pairs = (...fixed: [number, 1 | 2][]): HomeGear['dumbbells'] => ({
  fixed: fixed.map(([kg, count]) => ({ kg, count })),
  adjustable: null,
});
export const homeGear = (d: Partial<HomeGear> = {}, casa: string[] = ['mancuernas']): ResolvedGear =>
  resolveGear({
    equipment: { ...defaultTrainingProfile().equipment, casa, casa_detalle: { ...EMPTY_GEAR, ...d } },
  });
