import { useEffect, useMemo, useState } from 'preact/hooks';
import { MUSCLE_GROUPS, type MuscleGroup, type WorkoutRow } from '../../shared/exercise-library';
import {
  HEAT_LEVEL_LABELS,
  computeMuscleSnapshot,
  type ExerciseInfo,
  type GymSetLike,
  type HeatLevel,
  type MusclePeriod,
  type SwimSetLike,
} from '../../shared/muscle-volume';
import { navigateBack } from '../back';
import { BodyAnatomyMap } from './MusculaturaMap';
import { localDb } from '../db/local';
import { refreshExerciseCatalog } from '../exercise-catalog';
import { getMascotName } from '../mascot-name';
import { todayLocal } from '../today';
import { IconBack, IconChevronLeft, IconChevronRight } from '../components/Icons';
import { Mascot } from '../components/Mascot';

const PERIODS: [MusclePeriod, string][] = [
  ['day', 'Día'],
  ['week', 'Semana'],
  ['month', 'Mes'],
];

const VIEWS: ['both' | 'front' | 'back', string][] = [
  ['both', 'Ambos'],
  ['front', 'Frente'],
  ['back', 'Espalda'],
];

type LoadedData = {
  workouts: WorkoutRow[];
  gymSets: GymSetLike[];
  swimSets: SwimSetLike[];
  exercises: ExerciseInfo[];
};

function onKeyActivate(e: KeyboardEvent, fn: () => void) {
  if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault();
    fn();
  }
}

function BalanceFlower({
  entries,
  selected,
  onSelect,
}: {
  entries: { id: MuscleGroup; label: string; series: number; load: number; level: HeatLevel }[];
  selected: MuscleGroup;
  onSelect: (m: MuscleGroup) => void;
}) {
  const maxLoad = Math.max(1, ...entries.map((e) => e.load));
  const cx = 140;
  const cy = 140;
  const count = entries.length;

  return (
    <svg class="musc-flower" viewBox="0 0 280 280" role="group" aria-label="Flor de equilibrio muscular">
      <circle cx={cx} cy={cy} r="96" class="flower-ring" />
      <circle cx={cx} cy={cy} r="62" class="flower-ring" />
      {entries.map((e, i) => {
        const angleDeg = (i * 360) / count - 90;
        const rad = (angleDeg * Math.PI) / 180;
        const ratio = e.load > 0 ? Math.max(0.28, e.load / maxLoad) : 0.16;
        const len = 36 + ratio * 56;
        const w = 18 + ratio * 9;
        const isOn = selected === e.id;
        const labelR = 114;
        const lx = cx + Math.cos(rad) * labelR;
        const ly = cy + Math.sin(rad) * labelR;
        const path = `M 0 0 C ${-w} ${-len * 0.42}, ${-w * 0.85} ${-len * 0.92}, 0 ${-len} C ${w * 0.85} ${-len * 0.92}, ${w} ${-len * 0.42}, 0 0 Z`;
        return (
          <g key={e.id}>
            <g
              class="flower-petal-group"
              role="button"
              tabIndex={0}
              aria-pressed={isOn}
              aria-label={`${e.label}: ${e.series} ${e.series === 1 ? 'serie' : 'series'}, ${HEAT_LEVEL_LABELS[e.level]}`}
              data-muscle={e.id}
              data-level={String(e.level)}
              transform={`translate(${cx}, ${cy}) rotate(${angleDeg + 90})`}
              onClick={() => onSelect(e.id)}
              onKeyDown={(ev) => onKeyActivate(ev, () => onSelect(e.id))}
            >
              <path d={path} class={`flower-petal${isOn ? ' on' : ''}`} />
            </g>
            <text
              x={lx}
              y={ly}
              class={`flower-label${isOn ? ' on' : ''}`}
              text-anchor="middle"
              dominant-baseline="central"
              aria-hidden="true"
            >
              {e.label}
            </text>
          </g>
        );
      })}
      <circle cx={cx} cy={cy} r="20" class="flower-core" />
      <circle cx={cx - 5} cy={cy - 2} r="2" fill="var(--ink)" />
      <circle cx={cx + 5} cy={cy - 2} r="2" fill="var(--ink)" />
      <path
        d={`M ${cx - 4.5} ${cy + 5} Q ${cx} ${cy + 9} ${cx + 4.5} ${cy + 5}`}
        fill="none"
        stroke="var(--ink)"
        stroke-width="1.8"
        stroke-linecap="round"
      />
    </svg>
  );
}

export function Musculatura() {
  const today = todayLocal();
  const [data, setData] = useState<LoadedData | null>(null);
  const [failed, setFailed] = useState(false);
  const [period, setPeriod] = useState<MusclePeriod>('week');
  const [offset, setOffset] = useState<0 | 1>(0);
  const [view, setView] = useState<'both' | 'front' | 'back'>('both');
  const [selected, setSelected] = useState<MuscleGroup | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const [workouts, gymSets, swimSets, exercises] = await Promise.all([
        localDb.table('workout').toArray(),
        localDb.table('gym_set').toArray(),
        localDb.table('swim_set').toArray(),
        localDb.exercises.toArray(),
      ]);
      if (!alive) return;
      setData({
        workouts: workouts as unknown as WorkoutRow[],
        gymSets: gymSets as unknown as GymSetLike[],
        swimSets: swimSets as unknown as SwimSetLike[],
        exercises: exercises as unknown as ExerciseInfo[],
      });
    };
    void (async () => {
      await load();
      await refreshExerciseCatalog();
      // Un ejercicio que falte en el teléfono perdería sus series y no cuadraría con Progreso.
      const known = new Set((await localDb.exercises.toCollection().primaryKeys()).map(String));
      const sets = await localDb.table('gym_set').toArray();
      if (sets.some((s) => !known.has(String(s.exercise_id)))) await refreshExerciseCatalog(true);
      if (alive) await load();
    })().catch(() => {
      if (alive) setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const snap = useMemo(() => {
    if (!data) return null;
    return computeMuscleSnapshot({
      today,
      period,
      offset,
      workouts: data.workouts,
      gymSets: data.gymSets,
      swimSets: data.swimSets,
      exercises: data.exercises,
    });
  }, [data, today, period, offset]);

  const activeMuscle: MuscleGroup = useMemo(() => {
    if (selected) return selected;
    if (!snap) return 'espalda';
    const top = MUSCLE_GROUPS.map(([id]) => snap.muscles[id]).sort((a, b) => b.load - a.load)[0];
    return top && top.load > 0 ? top.id : 'espalda';
  }, [selected, snap]);

  if (failed) {
    return (
      <main class="screen-enter">
        <header class="subbar">
          <a
            class="back-btn"
            href="/progreso"
            aria-label="Volver a Progreso"
            onClick={(e) => {
              e.preventDefault();
              navigateBack('/progreso');
            }}
          >
            <IconBack size={20} />
          </a>
          <div class="subbar-title">
            <h1 class="musc-title">Tu musculatura</h1>
          </div>
        </header>
        <p class="error" role="alert">
          No pudimos leer tus entrenos guardados. Cierra la app y vuelve a abrirla.
        </p>
      </main>
    );
  }

  if (!snap) {
    return (
      <main class="screen-enter" aria-busy="true">
        <header class="subbar">
          <a
            class="back-btn"
            href="/progreso"
            aria-label="Volver a Progreso"
            onClick={(e) => {
              e.preventDefault();
              navigateBack('/progreso');
            }}
          >
            <IconBack size={20} />
          </a>
          <div class="subbar-title">
            <h1 class="musc-title">Tu musculatura</h1>
          </div>
        </header>
        <span class="sr">Cargando tu musculatura…</span>
        <div class="sk-card sm" />
        <div class="sk-card" />
      </main>
    );
  }

  const levels = Object.fromEntries(MUSCLE_GROUPS.map(([id]) => [id, snap.muscles[id].level])) as Record<
    MuscleGroup,
    HeatLevel
  >;
  const entry = snap.muscles[activeMuscle];
  const listEntries = MUSCLE_GROUPS.map(([id]) => snap.muscles[id]);
  const maxLoad = Math.max(1, ...listEntries.map((m) => m.load));
  const name = getMascotName();

  return (
    <main class="screen-enter musc-screen">
      <header class="subbar">
        <a
          class="back-btn"
          href="/progreso"
          aria-label="Volver a Progreso"
          onClick={(e) => {
            e.preventDefault();
            navigateBack('/progreso');
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1 class="musc-title">Tu musculatura</h1>
        </div>
        <a class="link musc-top-link" href="/entreno/sugerido">
          Ejercicio
        </a>
      </header>

      <section class="card musc-companion" aria-label={`Acompañamiento de ${name}`}>
        <div class="hero-top">
          <Mascot mood={snap.touchedGroups > 0 ? 'happy' : 'rest'} size={52} name={name} />
          <p class="mascot-bubble" aria-live="polite">
            {snap.taliBubble}
          </p>
        </div>
        <div class="musc-stats num">
          <span>
            <strong>{snap.totalSeries}</strong> {snap.totalSeries === 1 ? 'serie' : 'series'}
          </span>
          <span>
            <strong>{snap.touchedGroups}</strong> de 7 grupos
          </span>
          <span>{snap.pace}</span>
        </div>
        <p class="muted">
          Las series son de pesas y cuentan en su músculo principal
          {snap.otherSets > 0 ? ` (${snap.otherSets} en otros)` : ''}. La natación, el cardio y los músculos de apoyo se
          ven en el mapa.
        </p>
      </section>

      <section class="musc-controls" aria-label="Periodo">
        <div class="musc-tabs" role="tablist" aria-label="Elegir periodo">
          {PERIODS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              class={`musc-tab${period === id ? ' on' : ''}`}
              aria-selected={period === id}
              onClick={() => {
                setPeriod(id);
                setOffset(0);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div class="musc-stepper">
          <button
            type="button"
            class="icon-btn"
            aria-label="Periodo anterior"
            disabled={offset === 1}
            onClick={() => setOffset(1)}
          >
            <IconChevronLeft size={20} />
          </button>
          <span class="musc-date-label num" aria-live="polite">
            {snap.label}
          </span>
          <button
            type="button"
            class="icon-btn"
            aria-label="Periodo actual"
            disabled={offset === 0}
            onClick={() => setOffset(0)}
          >
            <IconChevronRight size={20} />
          </button>
        </div>
      </section>

      <section class="card musc-map-card" aria-label="Mapa muscular interactivo">
        <div class="musc-view-row" role="group" aria-label="Vista del cuerpo">
          {VIEWS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              class={`chip${view === id ? ' on' : ''}`}
              aria-pressed={view === id}
              onClick={() => setView(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <BodyAnatomyMap view={view} levels={levels} selected={activeMuscle} onSelect={setSelected} />

        <div class="musc-legend" aria-hidden="true">
          {([0, 1, 2, 3] as HeatLevel[]).map((lvl) => (
            <span key={lvl} class="musc-legend-item">
              <span class="musc-legend-dot" data-level={String(lvl)} />
              {HEAT_LEVEL_LABELS[lvl]}
            </span>
          ))}
        </div>
      </section>

      <section class="card musc-inspector" aria-live="polite" aria-label="Detalle del grupo seleccionado">
        <div class="section-head">
          <h2>{entry.label}</h2>
          <span class="musc-level-pill" data-level={String(entry.level)}>
            {HEAT_LEVEL_LABELS[entry.level]}
          </span>
        </div>
        <p class="musc-inspector-meta num">
          {entry.series} {entry.series === 1 ? 'serie' : 'series'} · {entry.sessions}{' '}
          {entry.sessions === 1 ? 'sesión' : 'sesiones'}
        </p>
        <p class="muted">{entry.note}</p>
        {entry.exercises.length > 0 ? (
          <ul class="musc-chip-list" aria-label="Ejercicios recientes">
            {entry.exercises.map((chip) => (
              <li key={chip} class="musc-ex-chip">
                {chip}
              </li>
            ))}
          </ul>
        ) : (
          <p class="musc-empty-hint">Sin registros en este periodo — todo bien si hoy toca descansar.</p>
        )}
        <a class="btn primary full" href={`/entreno/sugerido?ver=pesas&grupo=${activeMuscle}`}>
          Ver ejercicios de {entry.label} →
        </a>
      </section>

      <section class="card musc-flower-card" aria-label="Flor de equilibrio">
        <div class="section-head">
          <h2>Flor de equilibrio</h2>
          <span class="muted num">{snap.touchedGroups} de 7</span>
        </div>
        <BalanceFlower entries={listEntries} selected={activeMuscle} onSelect={setSelected} />
        <ul class="musc-group-list" role="list">
          {listEntries.map((m) => {
            const pct = m.load > 0 ? Math.max(10, Math.round((m.load / maxLoad) * 100)) : 0;
            const isOn = activeMuscle === m.id;
            return (
              <li key={m.id}>
                <button
                  type="button"
                  class={`musc-group-row${isOn ? ' on' : ''}`}
                  aria-pressed={isOn}
                  onClick={() => setSelected(m.id)}
                >
                  <span class="musc-group-name">{m.label}</span>
                  <span class="musc-group-track" aria-hidden="true">
                    <span class="musc-group-fill" data-level={String(m.level)} style={{ width: `${pct}%` }} />
                  </span>
                  <span class="musc-group-val num">{m.series}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </main>
  );
}
