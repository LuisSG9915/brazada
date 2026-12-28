import { describe, it, expect } from 'vitest';
import {
  PHASE_LIMITS,
  applyTempo,
  isValidPhases,
  parseCustomPhases,
  phasesError,
  serializePhases,
  type Phase,
} from '../../src/shared/breath/phases';
import {
  BREATH_PATTERNS,
  BREATH_INTENTS,
  PATTERN_IDS,
  airwayHint,
  boxPhases,
  defaultMinutes,
  patternCycleMs,
  patternsByIntent,
  resolvePhases,
  type CatalogPatternId,
} from '../../src/shared/breath/patterns';

const ok: Phase[] = [
  { type: 'inhale', ms: 4000 },
  { type: 'exhale', ms: 6000 },
];

describe('phasesError: cotas seguras', () => {
  it('acepta inhala→(extra)→retén*→exhala→retén*', () => {
    expect(phasesError(ok)).toBeNull();
    expect(
      phasesError([
        { type: 'inhale', ms: 2000 },
        { type: 'inhale_topup', ms: 1000 },
        { type: 'exhale', ms: 6000 },
      ]),
    ).toBeNull();
    expect(
      phasesError([
        { type: 'inhale', ms: 4000 },
        { type: 'hold', ms: 7000 },
        { type: 'exhale', ms: 8000 },
        { type: 'hold', ms: 2000 },
      ]),
    ).toBeNull();
  });

  it('exige el orden: empezar por inhalar, un solo extra pegado a la inhalación, una exhalación', () => {
    expect(
      phasesError([
        { type: 'exhale', ms: 4000 },
        { type: 'inhale', ms: 4000 },
      ]),
    ).not.toBeNull();
    expect(phasesError([{ type: 'hold', ms: 2000 }, ...ok])).not.toBeNull();
    expect(phasesError([{ type: 'inhale_topup', ms: 1000 }, ...ok])).not.toBeNull();
    expect(
      phasesError([
        { type: 'inhale', ms: 3000 },
        { type: 'hold', ms: 1000 },
        { type: 'inhale_topup', ms: 1000 },
        { type: 'exhale', ms: 6000 },
      ]),
    ).not.toBeNull();
    expect(
      phasesError([
        { type: 'inhale', ms: 3000 },
        { type: 'inhale_topup', ms: 1000 },
        { type: 'inhale_topup', ms: 1000 },
        { type: 'exhale', ms: 6000 },
      ]),
    ).not.toBeNull();
    expect(phasesError([...ok, ...ok])).not.toBeNull();
    expect(
      phasesError([
        { type: 'inhale', ms: 4000 },
        { type: 'hold', ms: 4000 },
      ]),
    ).not.toBeNull(); // sin exhalar
  });

  it('acota cada fase y el ciclo', () => {
    expect(
      phasesError([
        { type: 'inhale', ms: PHASE_LIMITS.minMs - 1 },
        { type: 'exhale', ms: 6000 },
      ]),
    ).not.toBeNull();
    expect(
      phasesError([
        { type: 'inhale', ms: PHASE_LIMITS.maxMs.inhale + 1 },
        { type: 'exhale', ms: 6000 },
      ]),
    ).not.toBeNull();
    expect(
      phasesError([
        { type: 'inhale', ms: 4000 },
        { type: 'exhale', ms: PHASE_LIMITS.maxMs.exhale + 1 },
      ]),
    ).not.toBeNull();
    expect(
      phasesError([
        { type: 'inhale', ms: 3000 },
        { type: 'hold', ms: PHASE_LIMITS.maxMs.hold + 1 },
        { type: 'exhale', ms: 6000 },
      ]),
    ).not.toBeNull();
    expect(
      phasesError([
        { type: 'inhale', ms: 3000 },
        { type: 'inhale_topup', ms: PHASE_LIMITS.maxMs.inhale_topup + 1 },
        { type: 'exhale', ms: 6000 },
      ]),
    ).not.toBeNull();
  });

  it('un ciclo de menos de 4 s (más de 15 resp/min) se rechaza: riesgo de hiperventilar', () => {
    expect(PHASE_LIMITS.minCycleMs).toBe(4000);
    expect(
      phasesError([
        { type: 'inhale', ms: 2000 },
        { type: 'exhale', ms: 1000 },
      ]),
    ).not.toBeNull(); // 2-0-1
    expect(
      phasesError([
        { type: 'inhale', ms: 2000 },
        { type: 'exhale', ms: 2000 },
      ]),
    ).toBeNull();
  });

  it('ciclo máximo de 60 s y máximo de 8 fases', () => {
    expect(
      phasesError([
        { type: 'inhale', ms: 15000 },
        { type: 'hold', ms: 20000 },
        { type: 'exhale', ms: 20000 },
        { type: 'hold', ms: 20000 },
      ]),
    ).not.toBeNull();
    const many: Phase[] = [
      { type: 'inhale', ms: 1000 },
      { type: 'inhale_topup', ms: 1000 },
      ...Array.from({ length: 6 }, () => ({ type: 'hold', ms: 1000 }) as Phase),
      { type: 'exhale', ms: 1000 },
    ];
    expect(many.length).toBe(9);
    expect(phasesError(many)).not.toBeNull();
  });

  it('rechaza basura: no arreglo, no enteros, tipos desconocidos, NaN, Infinity', () => {
    expect(phasesError(null)).not.toBeNull();
    expect(phasesError('x')).not.toBeNull();
    expect(phasesError([])).not.toBeNull();
    expect(phasesError([null, 1])).not.toBeNull();
    expect(
      phasesError([
        { type: 'inhale', ms: 4000.5 },
        { type: 'exhale', ms: 6000 },
      ]),
    ).not.toBeNull();
    expect(
      phasesError([
        { type: 'inhale', ms: Number.NaN },
        { type: 'exhale', ms: 6000 },
      ]),
    ).not.toBeNull();
    expect(
      phasesError([
        { type: 'inhale', ms: Infinity },
        { type: 'exhale', ms: 6000 },
      ]),
    ).not.toBeNull();
    expect(
      phasesError([
        { type: 'sniff', ms: 4000 },
        { type: 'exhale', ms: 6000 },
      ]),
    ).not.toBeNull();
    expect(
      phasesError([
        { type: 'inhale', ms: '4000' },
        { type: 'exhale', ms: 6000 },
      ]),
    ).not.toBeNull();
    expect(isValidPhases(ok)).toBe(true);
    expect(isValidPhases([])).toBe(false);
  });
});

describe('custom_phases: serialización', () => {
  it('ida y vuelta, y el peor caso cabe en 500 caracteres', () => {
    const json = serializePhases(ok);
    expect(parseCustomPhases(json)).toEqual(ok);
    const worst: Phase[] = [
      { type: 'inhale', ms: 15000 },
      { type: 'inhale_topup', ms: 5000 },
      { type: 'hold', ms: 20000 },
      { type: 'hold', ms: 20000 },
      { type: 'hold', ms: 20000 },
      { type: 'hold', ms: 20000 },
      { type: 'exhale', ms: 20000 },
      { type: 'hold', ms: 20000 },
    ];
    expect(worst.length).toBe(PHASE_LIMITS.maxPhases);
    expect(serializePhases(worst).length).toBeLessThanOrEqual(PHASE_LIMITS.maxJsonChars);
  });

  it('JSON roto, no arreglo o fases fuera de cota devuelven null', () => {
    expect(parseCustomPhases('no json')).toBeNull();
    expect(parseCustomPhases('{"a":1}')).toBeNull();
    expect(parseCustomPhases('[]')).toBeNull();
    expect(
      parseCustomPhases(
        JSON.stringify([
          { type: 'inhale', ms: 100 },
          { type: 'exhale', ms: 6000 },
        ]),
      ),
    ).toBeNull();
    expect(parseCustomPhases('x'.repeat(PHASE_LIMITS.maxJsonChars + 1))).toBeNull();
  });
});

describe('catálogo de patrones', () => {
  it('ids estables: los tres originales primero, luego los nuevos y libre', () => {
    expect(PATTERN_IDS.slice(0, 3)).toEqual(['caja', '478', 'suave']);
    expect([...PATTERN_IDS].sort()).toEqual(
      [
        'abdominal',
        'activacion',
        'bajar',
        'caja',
        'coherente',
        'descanso_exhalar',
        'labios',
        'libre',
        'oceanica',
        'pausa_breve',
        '478',
        'suave',
        'suspiro',
      ].sort(),
    );
  });

  it('todos los patrones cumplen las cotas de seguridad', () => {
    for (const [id, p] of Object.entries(BREATH_PATTERNS)) {
      expect(phasesError(p.phases), id).toBeNull();
      expect(patternCycleMs(id as keyof typeof BREATH_PATTERNS), id).toBeGreaterThanOrEqual(PHASE_LIMITS.minCycleMs);
    }
  });

  it('los tres patrones originales conservan sus tiempos', () => {
    // Las filas ya guardadas usan estos ids: sus tiempos no deben cambiar.
    expect(BREATH_PATTERNS.caja.phases.map((p) => [p.type, p.ms])).toEqual([
      ['inhale', 4000],
      ['hold', 4000],
      ['exhale', 4000],
      ['hold', 4000],
    ]);
    expect(BREATH_PATTERNS['478'].phases.map((p) => [p.type, p.ms])).toEqual([
      ['inhale', 4000],
      ['hold', 7000],
      ['exhale', 8000],
    ]);
    expect(BREATH_PATTERNS.suave.phases.map((p) => [p.type, p.ms])).toEqual([
      ['inhale', 4000],
      ['exhale', 6000],
    ]);
  });

  it('suspiro fisiológico: doble inhalación nasal 2 s + 1 s y exhalación larga de 6 s por la boca', () => {
    const s = BREATH_PATTERNS.suspiro;
    expect(s.phases).toEqual([
      { type: 'inhale', ms: 2000 },
      { type: 'inhale_topup', ms: 1000 },
      { type: 'exhale', ms: 6000 },
    ]);
    expect(s.intent).toBe('calmar');
    expect(s.airway).toEqual({ in: 'nariz', out: 'boca' });
    expect(airwayHint('suspiro', 'inhale_topup')).toBe('Por la nariz');
    expect(airwayHint('suspiro', 'exhale')).toBe('Suelta suave por la boca');
    expect(airwayHint('suspiro', 'hold')).toBeNull();
  });

  it('coherente 5.5 / 5.5 sin retenciones; bajar 3-0-6; 478 con tema nocturno', () => {
    expect(BREATH_PATTERNS.coherente.phases).toEqual([
      { type: 'inhale', ms: 5500 },
      { type: 'exhale', ms: 5500 },
    ]);
    expect(BREATH_PATTERNS.bajar.phases).toEqual([
      { type: 'inhale', ms: 3000 },
      { type: 'exhale', ms: 6000 },
    ]);
    expect(BREATH_PATTERNS.bajar.intent).toBe('recuperar');
    expect(BREATH_PATTERNS['478'].night).toBe(true);
    expect(BREATH_PATTERNS.suspiro.night).toBeFalsy();
  });

  it('activación 3-0-2: nasal, opt-in, máx. 1 min, no apta para menores y con aviso', () => {
    const a = BREATH_PATTERNS.activacion;
    expect(a.phases).toEqual([
      { type: 'inhale', ms: 3000 },
      { type: 'exhale', ms: 2000 },
    ]);
    expect(a.airway).toEqual({ in: 'nariz', out: 'nariz' });
    expect(a.optIn).toBe(true);
    expect(a.maxMinutes).toBe(1);
    expect(a.minorAllowed).toBe(false);
    expect(a.intent).toBe('energia');
    expect(a.safety).toMatch(/sentad/i);
    expect(a.safety).toMatch(/agua/i);
    expect(a.safety).toMatch(/embarazo/i);
  });

  it('solo la activación es opt-in y está vedada a menores; el resto no lleva tope de minutos', () => {
    for (const [id, p] of Object.entries(BREATH_PATTERNS)) {
      if (id === 'activacion') continue;
      expect(p.optIn, id).toBeFalsy();
      expect(p.minorAllowed, id).toBe(true);
      expect(p.maxMinutes, id).toBeUndefined();
    }
  });

  it('cada patrón tiene intención, etiqueta y descripción; cada intención con patrones tiene resultado', () => {
    for (const p of Object.values(BREATH_PATTERNS)) {
      expect(BREATH_INTENTS).toContain(p.intent);
      expect(p.label.length).toBeGreaterThan(0);
      expect(p.description.length).toBeGreaterThan(0);
    }
    expect(patternsByIntent('calmar')).toEqual(expect.arrayContaining(['suspiro']));
    expect(patternsByIntent('dormir')).toEqual(['478']);
    expect(patternsByIntent('energia')).toEqual(['activacion']);
    expect(patternsByIntent('libre')).toEqual([]); // libre no está en el catálogo fijo
  });

  it('caja escala 3–6 s y la estándar es 4 s', () => {
    expect(boxPhases(3).map((p) => p.ms)).toEqual([3000, 3000, 3000, 3000]);
    expect(boxPhases(6).map((p) => p.ms)).toEqual([6000, 6000, 6000, 6000]);
    expect(boxPhases(4)).toEqual(BREATH_PATTERNS.caja.phases);
    expect(() => boxPhases(2)).toThrow(RangeError);
    expect(() => boxPhases(7)).toThrow(RangeError);
    expect(() => boxPhases(4.5)).toThrow(RangeError);
  });

  it('resolvePhases: catálogo, libre con custom válido, y null si falta o es inválido', () => {
    expect(resolvePhases('suave')).toEqual(BREATH_PATTERNS.suave.phases);
    expect(resolvePhases('libre', serializePhases(ok))).toEqual(ok);
    expect(resolvePhases('libre')).toBeNull();
    expect(resolvePhases('libre', '[]')).toBeNull();
    expect(resolvePhases('caja', serializePhases(ok))).toEqual(BREATH_PATTERNS.caja.phases); // el custom solo vale en libre
  });
});

describe('applyTempo: ±0.5 s en inhalar y exhalar', () => {
  const suspiro = BREATH_PATTERNS.suspiro.phases;

  it('0 devuelve las mismas fases; suma el desfase a inhale y exhale, no a retenciones ni al extra', () => {
    expect(applyTempo(BREATH_PATTERNS.caja.phases, 0)).toEqual(BREATH_PATTERNS.caja.phases);
    expect(applyTempo(BREATH_PATTERNS.caja.phases, 500)?.map((p) => p.ms)).toEqual([4500, 4000, 4500, 4000]);
    expect(applyTempo(suspiro, -500)?.map((p) => p.ms)).toEqual([1500, 1000, 5500]);
  });

  it('devuelve null si el resultado se sale de las cotas (no permite acelerar a hiperventilar)', () => {
    expect(applyTempo(BREATH_PATTERNS.activacion.phases, -500)?.map((p) => p.ms)).toEqual([2500, 1500]);
    expect(applyTempo(BREATH_PATTERNS.activacion.phases, -1000)).toBeNull(); // ciclo de 3 s
    expect(applyTempo(ok, 20_000)).toBeNull();
    expect(
      applyTempo(
        [
          { type: 'inhale', ms: 1000 },
          { type: 'exhale', ms: 3000 },
        ],
        -500,
      ),
    ).toBeNull(); // ciclo de 3 s
  });
});

it('duración inicial de cada ritmo', () => {
  expect(Object.fromEntries(PATTERN_IDS.map((id) => [id, defaultMinutes(id)]))).toEqual({
    caja: 3,
    '478': 3,
    suave: 3,
    suspiro: 1.5,
    coherente: 5,
    bajar: 3,
    activacion: 1,
    abdominal: 3,
    labios: 3,
    pausa_breve: 3,
    descanso_exhalar: 3,
    oceanica: 3,
    libre: 3,
  });
});

it('los cinco ritmos nuevos tienen los tiempos del diseño', () => {
  const secs = (id: CatalogPatternId) => BREATH_PATTERNS[id].phases.map((p) => [p.type, p.ms / 1000]);
  expect(secs('abdominal')).toEqual([
    ['inhale', 3],
    ['exhale', 4],
  ]);
  expect(secs('labios')).toEqual([
    ['inhale', 2],
    ['exhale', 4],
  ]);
  expect(secs('pausa_breve')).toEqual([
    ['inhale', 4],
    ['hold', 2],
    ['exhale', 6],
  ]);
  expect(secs('descanso_exhalar')).toEqual([
    ['inhale', 5],
    ['exhale', 5],
    ['hold', 2],
  ]);
  expect(secs('oceanica')).toEqual([
    ['inhale', 5],
    ['exhale', 5],
  ]);
});

it('la indicación propia sustituye a la general solo en su fase', () => {
  expect(airwayHint('abdominal', 'inhale')).toBe('Por la nariz, hacia el abdomen');
  expect(airwayHint('abdominal', 'exhale')).toBe('Por la nariz');
  expect(airwayHint('labios', 'inhale')).toBe('Por la nariz');
  expect(airwayHint('labios', 'exhale')).toBe('Como si soplaras una vela sin apagarla');
  expect(airwayHint('oceanica', 'inhale')).toBe('Con un roce suave en la garganta');
  expect(airwayHint('oceanica', 'exhale')).toBe('Con un roce suave en la garganta');
  expect(airwayHint('pausa_breve', 'hold')).toBeNull();
});

it('Labios fruncidos no se acelera por debajo de 4 s', () => {
  expect(applyTempo(BREATH_PATTERNS.labios.phases, -1000)).not.toBeNull();
  expect(applyTempo(BREATH_PATTERNS.labios.phases, -1500)).toBeNull();
});
