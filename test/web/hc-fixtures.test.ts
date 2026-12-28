import 'fake-indexeddb/auto';
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { buildPayload, type DayData } from '../../src/web/health-connect';

/**
 * Fixtures que comparte el port nativo (HcPayload.kt → HcPayloadTest.kt). Se generan con el `buildPayload`
 * real de JS: si cambia su lógica, este test falla y hay que regenerar (UPDATE_HC_FIXTURES=1) y portar el cambio a Kotlin.
 */
const FILE = 'android/app/src/test/resources/hc/fixtures.json';
const TZ = 'America/Mexico_City';

const mins = (a: string, b: string) => Math.trunc((Date.parse(b) - Date.parse(a)) / 60000);
const stage = (stage: string, startDate: string, endDate: string) => ({
  stage,
  startDate,
  endDate,
  durationMinutes: mins(startDate, endDate),
});

type Case = {
  name: string;
  date: string;
  input: {
    sleep: any[];
    restingHr: any[];
    hrv: any[];
    steps: Record<string, number>;
    nightHr?: Record<string, any[]>;
    activeKcal?: Record<string, number>;
    spo2?: any[];
  };
};
const empty = { sleep: [], restingHr: [], hrv: [], steps: {} };

/** Lecturas de FC cada `stepSec` segundos desde `start`. */
const beats = (start: string, stepSec: number, values: number[]) =>
  values.map((value, i) => ({ startDate: new Date(Date.parse(start) + i * stepSec * 1000).toISOString(), value }));
const night = [{ startDate: '2026-12-17T05:00:00Z', endDate: '2026-12-17T12:00:00Z', stages: [] }];

const cases: Case[] = [
  {
    name: 'noche completa con etapas, despertar y borde',
    date: '2026-12-17',
    input: {
      ...empty,
      sleep: [
        {
          startDate: '2026-12-17T04:00:00Z',
          endDate: '2026-12-17T12:30:00Z',
          stages: [
            stage('awake', '2026-12-17T04:00:00Z', '2026-12-17T04:07:30Z'),
            stage('light', '2026-12-17T04:07:30Z', '2026-12-17T05:10:45Z'),
            stage('deep', '2026-12-17T05:10:45Z', '2026-12-17T06:20:10Z'),
            stage('awake', '2026-12-17T06:20:10Z', '2026-12-17T06:25:59Z'),
            stage('rem', '2026-12-17T06:25:59Z', '2026-12-17T07:30:00Z'),
            stage('asleep', '2026-12-17T07:30:00Z', '2026-12-17T08:00:00Z'),
            stage('light', '2026-12-17T08:00:00Z', '2026-12-17T12:25:00Z'),
            stage('awake', '2026-12-17T12:25:00Z', '2026-12-17T12:30:00Z'),
          ],
        },
      ],
    },
  },
  {
    name: 'siesta y noche: gana la sesión más larga',
    date: '2026-12-17',
    input: {
      ...empty,
      sleep: [
        {
          startDate: '2026-12-17T19:00:00Z',
          endDate: '2026-12-17T19:40:00Z',
          stages: [stage('light', '2026-12-17T19:00:00Z', '2026-12-17T19:40:00Z')],
        },
        {
          startDate: '2026-12-17T04:30:00Z',
          endDate: '2026-12-17T11:30:00Z',
          stages: [stage('deep', '2026-12-17T04:30:00Z', '2026-12-17T06:00:00Z')],
        },
      ],
    },
  },
  {
    name: 'noche partida en dos sesiones (hueco de 20 min): se une y el hueco cuenta como awake',
    date: '2026-12-17',
    input: {
      ...empty,
      sleep: [
        {
          startDate: '2026-12-17T04:00:00Z',
          endDate: '2026-12-17T08:00:00Z',
          stages: [
            stage('light', '2026-12-17T04:00:00Z', '2026-12-17T06:00:00Z'),
            stage('deep', '2026-12-17T06:00:00Z', '2026-12-17T08:00:00Z'),
          ],
        },
        {
          startDate: '2026-12-17T08:20:00Z',
          endDate: '2026-12-17T11:20:00Z',
          stages: [stage('rem', '2026-12-17T08:20:00Z', '2026-12-17T11:20:00Z')],
        },
      ],
    },
  },
  {
    name: 'dos sesiones con hueco de más de 60 min: no se unen, gana la más larga',
    date: '2026-12-17',
    input: {
      ...empty,
      sleep: [
        {
          startDate: '2026-12-17T04:00:00Z',
          endDate: '2026-12-17T07:00:00Z',
          stages: [stage('light', '2026-12-17T04:00:00Z', '2026-12-17T07:00:00Z')],
        },
        {
          startDate: '2026-12-17T09:00:00Z',
          endDate: '2026-12-17T11:00:00Z',
          stages: [stage('light', '2026-12-17T09:00:00Z', '2026-12-17T11:00:00Z')],
        },
      ],
    },
  },
  {
    name: 'sueño sin etapas',
    date: '2026-12-17',
    input: { ...empty, sleep: [{ startDate: '2026-12-17T05:00:00Z', endDate: '2026-12-17T12:00:00Z', stages: [] }] },
  },
  {
    name: 'FC en reposo y VFC con redondeo de .5',
    date: '2026-12-17',
    input: {
      ...empty,
      restingHr: [
        { startDate: '2026-12-17T14:00:00Z', value: 59 },
        { startDate: '2026-12-17T20:00:00Z', value: 60 },
      ],
      hrv: [
        { startDate: '2026-12-17T10:00:00Z', value: 40.04 },
        { startDate: '2026-12-17T11:00:00Z', value: 40.06 },
      ],
    },
  },
  {
    name: 'una muestra a las 23:30 locales cuenta para ese día',
    date: '2026-12-17',
    input: {
      ...empty,
      restingHr: [
        { startDate: '2026-12-18T05:30:00Z', value: 61 },
        { startDate: '2026-12-18T07:00:00Z', value: 80 },
      ],
    },
  },
  { name: 'pasos', date: '2026-12-17', input: { ...empty, steps: { '2026-12-17': 8348 } } },
  { name: 'cero pasos y nada más: sin datos', date: '2026-12-17', input: { ...empty, steps: { '2026-12-17': 0 } } },
  {
    name: 'FC en reposo estimada con la FC de la noche',
    date: '2026-12-17',
    input: {
      ...empty,
      sleep: night,
      nightHr: {
        '2026-12-17': beats(
          '2026-12-17T05:03:20Z',
          600,
          Array.from({ length: 41 }, (_, i) => 52 + ((i * 7) % 23)),
        ),
      },
    },
  },
  {
    name: 'la FC en reposo medida gana a la estimada',
    date: '2026-12-17',
    input: {
      ...empty,
      sleep: night,
      restingHr: [{ startDate: '2026-12-17T14:00:00Z', value: 63 }],
      nightHr: { '2026-12-17': beats('2026-12-17T05:00:00Z', 600, Array(20).fill(50)) },
    },
  },
  {
    name: 'estimada: ráfaga, valores imposibles, fuera de la noche y promedio en .5',
    date: '2026-12-17',
    input: {
      ...empty,
      sleep: night,
      nightHr: {
        '2026-12-17': [
          ...beats('2026-12-17T04:55:00Z', 60, [40, 40, 40, 40, 40]),
          ...beats('2026-12-17T05:00:00Z', 10, Array(29).fill(45)),
          ...beats(
            '2026-12-17T05:10:00Z',
            150,
            Array.from({ length: 40 }, (_, i) => 57 + (i % 2)),
          ),
          ...beats('2026-12-17T10:30:00Z', 60, [20, 29, 121, 200]),
          ...beats('2026-12-17T12:00:00Z', 60, [41, 41, 41]),
        ],
      },
    },
  },
  {
    name: 'estimada: 11 cubetas no alcanzan',
    date: '2026-12-17',
    input: {
      ...empty,
      sleep: night,
      nightHr: { '2026-12-17': beats('2026-12-17T05:00:00Z', 300, Array(11).fill(55)) },
    },
  },
  {
    name: 'estimada: 12 cubetas alcanzan',
    date: '2026-12-17',
    input: {
      ...empty,
      sleep: night,
      nightHr: { '2026-12-17': beats('2026-12-17T05:00:00Z', 300, Array(12).fill(55)) },
    },
  },
  {
    name: 'estimada: siesta de menos de 3 h no cuenta',
    date: '2026-12-17',
    input: {
      ...empty,
      sleep: [{ startDate: '2026-12-17T20:00:00Z', endDate: '2026-12-17T22:59:59Z', stages: [] }],
      nightHr: { '2026-12-17': beats('2026-12-17T20:00:00Z', 300, Array(30).fill(55)) },
    },
  },
  {
    name: 'estimada: noche partida, cuenta la FC de las dos sesiones',
    date: '2026-12-17',
    input: {
      ...empty,
      sleep: [
        { startDate: '2026-12-17T05:00:00Z', endDate: '2026-12-17T07:00:00Z', stages: [] },
        { startDate: '2026-12-17T07:30:00Z', endDate: '2026-12-17T10:00:00Z', stages: [] },
      ],
      nightHr: { '2026-12-17': beats('2026-12-17T05:00:00Z', 900, [...Array(8).fill(60), ...Array(12).fill(51)]) },
    },
  },
  {
    name: 'kcal activas: redondeo de .5 y solo del día',
    date: '2026-12-17',
    input: { ...empty, activeKcal: { '2026-12-16': 900, '2026-12-17': 420.5 } },
  },
  { name: 'kcal activas en cero no cuentan', date: '2026-12-17', input: { ...empty, activeKcal: { '2026-12-17': 0 } } },
  {
    name: 'kcal activas que redondean a cero no cuentan',
    date: '2026-12-17',
    input: { ...empty, activeKcal: { '2026-12-17': 0.4 } },
  },
  {
    name: 'SpO₂: solo dentro de la noche, sin valores imposibles y a un decimal',
    date: '2026-12-17',
    input: {
      ...empty,
      sleep: night,
      spo2: [
        { startDate: '2026-12-17T04:59:59Z', value: 80 },
        { startDate: '2026-12-17T05:00:00Z', value: 97 },
        { startDate: '2026-12-17T07:00:00Z', value: 95.5 },
        { startDate: '2026-12-17T08:00:00Z', value: 0 },
        { startDate: '2026-12-17T09:00:00Z', value: 96 },
        { startDate: '2026-12-17T09:30:00Z', value: 101 },
        { startDate: '2026-12-17T12:00:00Z', value: 80 },
      ],
    },
  },
  {
    name: 'SpO₂ sin noche no se envía',
    date: '2026-12-17',
    input: { ...empty, spo2: [{ startDate: '2026-12-17T07:00:00Z', value: 97 }] },
  },
  {
    name: 'reloj y teléfono anotan la misma noche: solo cuenta el que trae fases',
    date: '2026-12-17',
    input: {
      ...empty,
      sleep: [
        { sourceId: 'telefono', startDate: '2026-12-17T04:00:00Z', endDate: '2026-12-17T13:00:00Z', stages: [] },
        {
          sourceId: 'reloj',
          startDate: '2026-12-17T05:00:00Z',
          endDate: '2026-12-17T08:00:00Z',
          stages: [stage('light', '2026-12-17T05:00:00Z', '2026-12-17T08:00:00Z')],
        },
        {
          sourceId: 'reloj',
          startDate: '2026-12-17T08:15:00Z',
          endDate: '2026-12-17T12:00:00Z',
          stages: [stage('deep', '2026-12-17T08:15:00Z', '2026-12-17T12:00:00Z')],
        },
      ],
    },
  },
  {
    name: 'una sesión corta dentro de otra larga no acorta la noche',
    date: '2026-12-17',
    input: {
      ...empty,
      sleep: [
        { startDate: '2026-12-17T04:00:00Z', endDate: '2026-12-17T12:00:00Z', stages: [] },
        { startDate: '2026-12-17T05:00:00Z', endDate: '2026-12-17T06:00:00Z', stages: [] },
      ],
    },
  },
  {
    name: 'un despertar antes de medianoche no parte la noche',
    date: '2026-12-17',
    input: {
      ...empty,
      sleep: [
        { startDate: '2026-12-17T03:30:00Z', endDate: '2026-12-17T05:50:00Z', stages: [] },
        { startDate: '2026-12-17T06:10:00Z', endDate: '2026-12-17T12:00:00Z', stages: [] },
      ],
    },
  },
  {
    name: 'una siesta sola no es la noche',
    date: '2026-12-17',
    input: {
      ...empty,
      steps: { '2026-12-17': 100 },
      sleep: [{ startDate: '2026-12-17T21:00:00Z', endDate: '2026-12-17T22:00:00Z', stages: [] }],
    },
  },
  {
    name: 'VFC: solo la de la noche',
    date: '2026-12-17',
    input: {
      ...empty,
      sleep: night,
      hrv: [
        { startDate: '2026-12-17T05:30:00Z', value: 50 },
        { startDate: '2026-12-17T09:00:00Z', value: 60 },
        { startDate: '2026-12-17T22:00:00Z', value: 15 },
      ],
    },
  },
  {
    name: 'valores imposibles: se omiten sin perder el resto del día',
    date: '2026-12-17',
    input: {
      ...empty,
      steps: { '2026-12-17': 4000 },
      restingHr: [{ startDate: '2026-12-17T14:00:00Z', value: 250 }],
      hrv: [{ startDate: '2026-12-17T14:00:00Z', value: 900 }],
      activeKcal: { '2026-12-17': 99999 },
    },
  },
  {
    name: 'día sin datos',
    date: '2026-12-16',
    input: { ...empty, restingHr: [{ startDate: '2026-12-17T14:00:00Z', value: 59 }] },
  },
];

function generate() {
  return cases.map((c) => {
    const d: DayData = { ...c.input, hr: [], workouts: [] } as unknown as DayData;
    return { name: c.name, tz: TZ, date: c.date, input: c.input, expected: buildPayload(c.date, TZ, d) };
  });
}

it('los fixtures nativos coinciden con buildPayload', () => {
  const fresh = generate();
  if (process.env.UPDATE_HC_FIXTURES) writeFileSync(FILE, JSON.stringify(fresh, null, 2) + '\n');
  expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(JSON.parse(JSON.stringify(fresh)));
});
