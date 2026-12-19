import { describe, it, expect } from 'vitest';
import { buildVitals, type VitalsInput } from '../../src/web/vitals';

const base: VitalsInput = {
  sleepScore: 90, restingHr: 58, breathMinutes: 2,
  medsActive: 2, medsTaken: 1, minor: false,
  cycleHasLogs: true, cycleDay: 12,
};
const find = (i: VitalsInput, id: string) => buildVitals(i).find((v) => v.id === id);

describe('buildVitals', () => {
  it('devuelve los cinco anillos en orden', () => {
    expect(buildVitals(base).map((v) => v.id)).toEqual(['sueno', 'fc', 'respiracion', 'medicinas', 'ciclo']);
  });
  it('sueño con puntuación', () => {
    expect(find(base, 'sueno')).toMatchObject({ value: '90', pct: 90, href: '/sueno', aria: 'Sueño, puntuación 90, ver detalle' });
  });
  it('sueño sin datos', () => {
    expect(find({ ...base, sleepScore: null }, 'sueno')).toMatchObject({ value: '—', pct: 0, aria: 'Sueño, sin datos de anoche, ver detalle' });
  });
  it('fc en reposo con y sin datos', () => {
    expect(find(base, 'fc')).toMatchObject({ value: '58', pct: 100, href: '/sueno', aria: 'Frecuencia cardiaca en reposo, 58 latidos por minuto, ver detalle' });
    expect(find({ ...base, restingHr: null }, 'fc')).toMatchObject({ value: '—', pct: 0, aria: 'Frecuencia cardiaca en reposo, sin datos, ver detalle' });
  });
  it('respiración con y sin sesiones', () => {
    expect(find(base, 'respiracion')).toMatchObject({ value: '2 min', pct: 100, href: '/respiracion', aria: 'Respiración, 2 minutos hoy, empezar una sesión' });
    expect(find({ ...base, breathMinutes: 0 }, 'respiracion')).toMatchObject({ value: '0 min', pct: 0 });
  });
  it('medicinas: proporción y ocultas sin medicamentos o en menores', () => {
    expect(find(base, 'medicinas')).toMatchObject({ value: '1/2', pct: 50, href: '/medicamentos', aria: 'Medicinas, 1 de 2 tomadas hoy' });
    expect(find({ ...base, medsActive: 0, medsTaken: 0 }, 'medicinas')).toBeUndefined();
    expect(find({ ...base, minor: true }, 'medicinas')).toBeUndefined();
  });
  it('ciclo: día, registrar sin estimación y oculto sin registros', () => {
    expect(find(base, 'ciclo')).toMatchObject({ value: 'D12', pct: 100, href: '/ciclo', aria: 'Ciclo, día 12, ver detalle' });
    expect(find({ ...base, cycleDay: null }, 'ciclo')).toMatchObject({ value: '+', pct: 0, aria: 'Ciclo, registrar' });
    expect(find({ ...base, cycleHasLogs: false }, 'ciclo')).toBeUndefined();
  });
});
