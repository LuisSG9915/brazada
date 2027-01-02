import { describe, it, expect } from 'vitest';
import { buildVitals, type VitalsInput } from '../../src/web/vitals';

const base: VitalsInput = {
  sleepScore: 90,
  restingHr: 58,
  breathMinutes: 2,
  medsActive: 2,
  medsTaken: 1,
  minor: false,
  cycleHasLogs: true,
  cycleDay: 12,
  isToday: true,
  date: '2026-12-10',
};
const find = (i: VitalsInput, id: string) => buildVitals(i).find((v) => v.id === id);

describe('buildVitals', () => {
  it('devuelve los cinco anillos en orden', () => {
    expect(buildVitals(base).map((v) => v.id)).toEqual(['sueno', 'fc', 'respiracion', 'medicinas', 'ciclo']);
  });
  it('sueño con puntuación', () => {
    expect(find(base, 'sueno')).toMatchObject({
      value: '90',
      pct: 90,
      href: '/sueno',
      aria: 'Sueño, puntuación 90, ver detalle',
    });
  });
  it('sueño sin datos', () => {
    expect(find({ ...base, sleepScore: null }, 'sueno')).toMatchObject({
      value: '—',
      pct: 0,
      aria: 'Sueño, sin datos de anoche, ver detalle',
    });
  });
  it('fc en reposo con y sin datos', () => {
    expect(find(base, 'fc')).toMatchObject({
      value: '58',
      pct: 0,
      href: '/sueno',
      aria: 'Frecuencia cardiaca en reposo, 58 latidos por minuto, ver detalle',
    });
    expect(find({ ...base, restingHr: null }, 'fc')).toMatchObject({
      value: '—',
      pct: 0,
      aria: 'Frecuencia cardiaca en reposo, sin datos, ver detalle',
    });
  });
  it('respiración con y sin sesiones', () => {
    expect(find(base, 'respiracion')).toMatchObject({
      value: '2m',
      pct: 0,
      href: '/respiracion',
      aria: 'Respiración, 2 minutos hoy, empezar una sesión',
    });
    expect(find({ ...base, breathMinutes: 0 }, 'respiracion')).toMatchObject({ value: '0m', pct: 0 });
  });
  it('en un día pasado los textos dicen «ese día» y no «hoy»', () => {
    const past = { ...base, isToday: false, breathMinutes: 3 };
    expect(find(past, 'respiracion')?.aria).toBe('Respiración, 3 minutos ese día, abrir');
    expect(find(past, 'medicinas')?.aria).toBe('Medicinas, 1 de 2 tomadas ese día');
    expect(find(past, 'sueno')?.href).toBe('/sueno?date=2026-12-10');
    expect(find(past, 'fc')?.href).toBe('/sueno?date=2026-12-10');
  });
  it('un valor de respiración de varios dígitos cabe en el anillo', () => {
    expect(find({ ...base, breathMinutes: 120 }, 'respiracion')?.value).toBe('120m');
  });
  it('una suma con decimales se muestra en minutos enteros', () => {
    expect(find({ ...base, breathMinutes: 1.1 + 2.2 + 2.8000000000000003 }, 'respiracion')).toMatchObject({
      value: '6m',
      aria: 'Respiración, 6 minutos hoy, empezar una sesión',
    });
    expect(find({ ...base, breathMinutes: 0.5 }, 'respiracion')).toMatchObject({ value: '1m', pct: 0 });
  });
  it('medicinas: proporción y ocultas sin medicamentos o en menores', () => {
    expect(find(base, 'medicinas')).toMatchObject({
      value: '1/2',
      pct: 50,
      href: '/medicamentos?desde=hoy',
      aria: 'Medicinas, 1 de 2 tomadas hoy',
    });
    expect(find({ ...base, medsActive: 0, medsTaken: 0 }, 'medicinas')).toBeUndefined();
    expect(find({ ...base, minor: true }, 'medicinas')).toBeUndefined();
  });
  it('ciclo: día, registrar sin estimación y oculto sin registros', () => {
    expect(find(base, 'ciclo')).toMatchObject({
      value: 'D12',
      pct: 0,
      href: '/ciclo',
      aria: 'Ciclo, día 12, ver detalle',
    });
    expect(find({ ...base, cycleDay: null }, 'ciclo')).toMatchObject({ value: '+', pct: 0, aria: 'Ciclo, registrar' });
    expect(find({ ...base, cycleHasLogs: false }, 'ciclo')).toBeUndefined();
  });
});

describe('anillo de sueño sin fases', () => {
  it('con horas pero sin puntuación muestra las horas, sin arco', () => {
    expect(find({ ...base, sleepScore: null, sleepHours: 7.5 }, 'sueno')).toMatchObject({
      value: '7:30',
      pct: 0,
      aria: 'Sueño, 7 h 30 min, ver detalle',
    });
  });
  it('con puntuación manda la puntuación', () => {
    expect(find({ ...base, sleepHours: 7.5 }, 'sueno')).toMatchObject({ value: '90' });
  });
});
