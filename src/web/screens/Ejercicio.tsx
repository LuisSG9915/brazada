import { EquipoPendiente, MiEquipoLink } from '../components/EquipoPendiente';
import type { ComponentChildren } from 'preact';
import { isMobility, levelOf, type Level } from '../../shared/exercise-meta';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import {
  LEVEL_OPTIONS,
  MUSCLE_GROUPS,
  MINE,
  PLACE_OPTIONS,
  SWIM_FOCUS_LABEL,
  filterExercises,
  monthSummary,
  sessionOfDay,
  type HistorySport,
  type MuscleGroup,
  type SessionOption,
  type Sport,
  type WorkoutRow,
} from '../../shared/exercise-library';
import { WARMUP_IDS } from '../../shared/combined-session';
import { isCardioExercise, type CatalogExercise } from '../../shared/workout-templates';
import { IconAlert, IconChevronRight, IconPlay, IconPlus } from '../components/Icons';
import { refreshExerciseCatalog } from '../exercise-catalog';
import { rememberExerciseList, takeExerciseList } from '../exercise-list-memory';
import { MisRutinas } from '../components/MisRutinas';
import { OwnExercises } from '../components/OwnExercises';
import { ContinuarRutina } from '../components/RutinaPendiente';
import {
  isDiscouraged,
  loadLibrary,
  missingHere,
  loadRecentLoad,
  loadWorkouts,
  type Library,
  type RecentLoad,
} from '../picked-session';
import { PLACES, currentPlace, fixedPlace, savePlace } from '../training-place';
import { queryDate, todayLocal } from '../today';
import { distanceLabel, swimUnit } from '../units';
import { SugerenciaEntreno } from './SugerenciaEntreno';

type Tab = 'para-ti' | Sport;
const TABS: [Tab, string][] = [
  ['para-ti', 'Para ti'],
  ['alberca', 'Alberca'],
  ['pesas', 'Pesas'],
  ['cardio', 'Cardio'],
  ['movilidad', 'Movilidad'],
];
const CARDIO: [string, string][] = [
  ['caminata', 'Caminata'],
  ['carrera', 'Carrera'],
  ['bici', 'Bici'],
  ['futbol', 'Fútbol'],
];
const PAGE = 24;

export function ChipGroup<T extends string>({
  label,
  options,
  value,
  onPick,
}: {
  label: string;
  options: [T, string][];
  value: T;
  onPick: (v: T) => void;
}) {
  return (
    <div class="chips sport-chips" role="group" aria-label={label}>
      {options.map(([v, l]) => (
        <button
          key={v}
          type="button"
          class={v === value ? 'chip on' : 'chip'}
          aria-pressed={v === value}
          onClick={() => onPick(v)}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export function Ejercicio({ onUseDraft }: { onUseDraft?: (href: string) => void }) {
  const { url, route } = useLocation();
  const params = new URL(url, 'https://brazada.local').searchParams;
  const ver = params.get('ver');
  const tab: Tab = TABS.find(([k]) => k === ver)?.[0] ?? 'para-ti';

  function pick(k: Tab) {
    const q = new URLSearchParams();
    if (k !== 'para-ti') q.set('ver', k);
    const date = queryDate();
    if (date) q.set('date', date);
    const qs = q.toString();
    route(qs ? `/entreno/sugerido?${qs}` : '/entreno/sugerido', true);
  }

  // El plan abre la rutina de un día concreto: ahí no se explora.
  if (params.get('desde') === 'plan') return <SugerenciaEntreno onUseDraft={onUseDraft} />;

  // En pantallas angostas la pestaña elegida puede quedar fuera de la vista.
  const showSelected = (el: HTMLButtonElement | null) => {
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };

  const tabs = (
    <nav class="sport-tabs" aria-label="Deportes">
      {TABS.map(([k, l]) => (
        <button
          key={k}
          ref={k === tab ? showSelected : undefined}
          type="button"
          class={k === tab ? 'sport-tab on' : 'sport-tab'}
          aria-current={k === tab ? 'true' : undefined}
          onClick={() => pick(k)}
        >
          {l}
        </button>
      ))}
    </nav>
  );
  if (tab === 'para-ti')
    return (
      <SugerenciaEntreno
        onUseDraft={onUseDraft}
        tabs={
          <>
            {tabs}
            <EquipoPendiente />
          </>
        }
      />
    );
  const rawGrupo = params.get('grupo');
  const initialMuscle: MuscleGroup | '' = MUSCLE_GROUPS.some(([k]) => k === rawGrupo) ? (rawGrupo as MuscleGroup) : '';
  return (
    <main class="screen-enter">
      <header class="subbar">
        <div class="subbar-title">
          <h1>Ejercicio</h1>
        </div>
        <div class="subbar-links">
          <MiEquipoLink />
          <a class="link" href="/progreso/musculatura">
            Musculatura
          </a>
          <a class="link" href="/entreno/historial">
            Historial
          </a>
        </div>
      </header>
      {tabs}
      <ContinuarRutina />
      {(tab === 'pesas' || tab === 'movilidad') && <EquipoPendiente />}
      <SportPanel key={`${tab}:${initialMuscle}`} sport={tab} initialMuscle={initialMuscle} />
    </main>
  );
}

function SportPanel({ sport, initialMuscle = '' }: { sport: Sport; initialMuscle?: MuscleGroup | '' }) {
  const date = queryDate() ?? todayLocal();
  const [lib, setLib] = useState<Library | null>(null);
  const [rows, setRows] = useState<WorkoutRow[]>([]);
  const [recent, setRecent] = useState<RecentLoad>();
  const [failed, setFailed] = useState(false);
  const canChoose = fixedPlace() == null;
  const [place, setPlace] = useState(currentPlace);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const [l, w, load] = await Promise.all([loadLibrary(date, 45, place), loadWorkouts(), loadRecentLoad(date)]);
      if (active) {
        setLib(l);
        setRows(w);
        setRecent(load);
      }
    };
    void (async () => {
      await load();
      await refreshExerciseCatalog();
      if (active) await load();
    })().catch(() => {
      if (active) setFailed(true);
    });
    return () => {
      active = false;
    };
  }, [date, place]);

  if (failed)
    return (
      <p class="error" role="alert">
        No se pudieron leer tus datos. Cierra la app y vuelve a abrirla.
      </p>
    );
  if (!lib)
    return (
      <div class="skeleton-stack" aria-busy="true">
        <span class="sr">Cargando…</span>
        <div class="sk-card sm" />
        <div class="sk-card" />
      </div>
    );

  const suffix = `?ver=${sport}${date !== todayLocal() ? `&date=${date}` : ''}`;
  const sessions = lib.sessions.filter((s) => s.sport === sport);
  const next = sessionOfDay(sessions, date, recent?.load, recent?.last);
  const strength = lib.catalog.filter((x) => !isCardioExercise(x) && !isMobility(x.id));
  const dateParam = date !== todayLocal() ? `&date=${date}` : '';

  return (
    <>
      {sport === 'pesas' && <MisRutinas date={date} />}
      {sport !== 'movilidad' && (
        <MonthCard sport={sport} rows={rows} date={date}>
          {next && (
            <a class="btn primary full" href={`/entreno/sesion/${next.id}${suffix}`}>
              <IconPlay size={17} />
              <span>Empezar</span>
            </a>
          )}
          {next && <p class="muted sport-next">{next.title}</p>}
        </MonthCard>
      )}
      {lib.constraints.labels_es.length > 0 && (
        <div class="constraint-list" aria-label="Avisos de hoy">
          {lib.constraints.labels_es.map((l) => (
            <span key={l} class="constraint-pill">
              <IconAlert size={14} />
              <span>{l}</span>
            </span>
          ))}
        </div>
      )}
      {sport === 'cardio' && (
        <section aria-labelledby="cardio-reg">
          <h2 id="cardio-reg">Registrar</h2>
          <ul class="sport-list" role="list">
            {CARDIO.map(([k, l]) => (
              <li key={k}>
                <a class="sport-row" href={`/entreno/nuevo?tab=otro&act=${k}${dateParam}`}>
                  <strong>{l}</strong>
                  <IconPlus size={18} />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {canChoose && (sport === 'pesas' || sport === 'movilidad') && (
        <div class="chips" role="group" aria-label="¿Dónde entrenas hoy?">
          {PLACES.map(([p, label]) => (
            <button
              key={p}
              type="button"
              class={place === p ? 'chip on' : 'chip'}
              aria-pressed={place === p}
              onClick={() => {
                savePlace(p);
                setPlace(p);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {sessions.length > 0 && <Sessions list={sessions} suffix={suffix} byFocus={sport === 'alberca'} />}
      {sport === 'pesas' && (
        <OwnExercises
          onChange={() => {
            void loadLibrary(date, 45, place)
              .then(setLib)
              .catch(() => undefined);
          }}
        />
      )}
      {sport === 'pesas' && (
        <Exercises list={strength} lib={lib} suffix={suffix} filters initialMuscle={initialMuscle} />
      )}
      {sport === 'cardio' && <Exercises list={lib.catalog.filter(isCardioExercise)} lib={lib} suffix={suffix} />}
      {sport === 'movilidad' && (
        <Exercises
          list={lib.catalog.filter((x) => WARMUP_IDS.includes(x.id) || isMobility(x.id))}
          lib={lib}
          suffix={suffix}
          filters
        />
      )}
    </>
  );
}

function MonthCard({
  sport,
  rows,
  date,
  children,
}: {
  sport: HistorySport;
  rows: WorkoutRow[];
  date: string;
  children?: ComponentChildren;
}) {
  const t = monthSummary(rows, sport, date);
  return (
    <section class="card sport-hero" aria-label="Este mes">
      <p class="muted">Este mes</p>
      <p class="sport-stats num">
        <span>
          <strong>{t.sessions}</strong> {t.sessions === 1 ? 'sesión' : 'sesiones'}
        </span>
        <span>
          <strong>{t.minutes.toLocaleString('es-MX')}</strong> min
        </span>
        {t.distance_m > 0 && (
          <span>
            <strong>{distanceLabel(t.distance_m, sport === 'alberca')}</strong>
          </span>
        )}
      </p>
      {children}
    </section>
  );
}

const BLOCKED: Record<'avisos' | 'equipo', string> = {
  avisos: 'Hoy no conviene por tus avisos',
  equipo: 'Falta equipo o el catálogo',
};

function Sessions({ list, suffix, byFocus }: { list: SessionOption[]; suffix: string; byFocus: boolean }) {
  const [focus, setFocus] = useState('');
  const shown = focus ? list.filter((s) => s.focus === focus) : list;
  return (
    <section aria-labelledby="sesiones">
      <h2 id="sesiones">Sesiones</h2>
      {byFocus && (
        <ChipGroup
          label="Objetivo"
          options={[['', 'Todas'], ...Object.entries(SWIM_FOCUS_LABEL)]}
          value={focus}
          onPick={setFocus}
        />
      )}
      <ul class="sport-list" role="list">
        {shown.map((s) => {
          const w = s.workout;
          return (
            <li key={s.id}>
              {w ? (
                <a class="sport-row" href={`/entreno/sesion/${s.id}${suffix}`}>
                  <span>
                    <strong>{s.title}</strong>
                    <small class="muted num">
                      {w.kind === 'swim'
                        ? `${w.total_distance_m?.toLocaleString('es-MX')} ${swimUnit()}`
                        : `${w.gym_exercises?.length} ejercicios`}{' '}
                      · ~{w.estimated_duration_min} min
                    </small>
                  </span>
                  <IconChevronRight size={18} />
                </a>
              ) : (
                <div class="sport-row off">
                  <span>
                    <strong>{s.title}</strong>
                    <small>{BLOCKED[s.blocked ?? 'avisos']}</small>
                  </span>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Exercises({
  list,
  lib,
  suffix,
  filters = false,
  initialMuscle = '',
}: {
  list: CatalogExercise[];
  lib: Library;
  suffix: string;
  filters?: boolean;
  initialMuscle?: MuscleGroup | '';
}) {
  // Al volver de una ficha, la lista sigue como estaba.
  const [back] = useState(() => takeExerciseList(suffix));
  const [q, setQ] = useState(back?.q ?? '');
  const [muscle, setMuscle] = useState<MuscleGroup | ''>(back?.muscle || initialMuscle);
  const [place, setPlace] = useState(back?.place ?? '');
  const [level, setLevel] = useState<Level | ''>(back?.level ?? '');
  const [limit, setLimit] = useState(back?.limit ?? PAGE);
  const opened = useRef<HTMLAnchorElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setLimit(PAGE);
  }, [q, muscle, place, level]);
  useLayoutEffect(() => {
    if (back && opened.current) window.scrollBy(0, opened.current.getBoundingClientRect().top - back.top);
  }, []);
  // «Con lo que tengo» solo existe en casa: al pasar a gimnasio se ven todos.
  const equip = place === MINE && !lib.gear ? '' : place;
  const found = filterExercises(list, {
    q,
    place: equip,
    muscle: muscle || null,
    level: level || null,
    gear: lib.gear,
  });

  return (
    <section aria-labelledby="ejercicios">
      <h2 id="ejercicios">Ejercicios</h2>
      {filters && list.length > 0 && (
        <div class="sport-filters">
          <label class="sr" for="ej-q">
            Buscar ejercicio
          </label>
          <input
            id="ej-q"
            value={q}
            enterKeyHint="search"
            placeholder="Buscar ejercicio"
            onInput={(e) => setQ((e.target as HTMLInputElement).value)}
          />
          <ChipGroup
            label="Músculo"
            options={[['', 'Todos'], ...MUSCLE_GROUPS] as [MuscleGroup | '', string][]}
            value={muscle}
            onPick={setMuscle}
          />
          <div class="filter-pair">
            <div>
              <label for="ej-equipo">Equipo</label>
              <select id="ej-equipo" value={equip} onChange={(e) => setPlace((e.target as HTMLSelectElement).value)}>
                {(lib.gear
                  ? [PLACE_OPTIONS[0]!, [MINE, 'Con lo que tengo'] as [string, string], ...PLACE_OPTIONS.slice(1)]
                  : PLACE_OPTIONS
                ).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label for="ej-nivel">Nivel</label>
              <select
                id="ej-nivel"
                value={level}
                onChange={(e) => setLevel((e.target as HTMLSelectElement).value as Level | '')}
              >
                <option value="">Todos</option>
                {LEVEL_OPTIONS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}
      {list.length === 0 && <p class="muted">Conéctate a internet una vez para descargar los ejercicios.</p>}
      {list.length > 0 && found.length === 0 && (
        <p class="muted" role="status">
          Ningún ejercicio coincide. Quita un filtro.
        </p>
      )}
      <ul class="ex-list" role="list">
        {found.slice(0, limit).map((x) => (
          <li key={x.id}>
            <a
              class="ex-pick"
              ref={x.id === back?.id ? opened : undefined}
              href={`/entreno/ejercicio/${encodeURIComponent(x.id)}${suffix}`}
              onClick={(e) =>
                rememberExerciseList(suffix, {
                  q,
                  muscle,
                  place,
                  level,
                  limit,
                  id: x.id,
                  top: e.currentTarget.getBoundingClientRect().top,
                })
              }
            >
              {x.images[0] ? (
                <img src={x.images[0]} alt="" loading="lazy" width={96} height={64} />
              ) : (
                <span class="ex-noimg" aria-hidden="true" />
              )}
              <span>
                {x.name}
                <br />
                <small class="muted">
                  {[x.muscle_groups.slice(0, 3).join(', '), levelOf(x.id)].filter(Boolean).join(' · ')}
                </small>
                {missingHere(x, lib).length > 0 && (
                  <>
                    <br />
                    <small class="ex-warn">Te falta: {missingHere(x, lib).join(', ')}</small>
                  </>
                )}
                {isDiscouraged(x, lib) && (
                  <>
                    <br />
                    <small class="ex-warn">Hoy no conviene</small>
                  </>
                )}
              </span>
            </a>
          </li>
        ))}
      </ul>
      {found.length > limit && (
        <button type="button" class="btn full" onClick={() => setLimit(limit + PAGE)}>
          Ver más ({found.length - limit})
        </button>
      )}
    </section>
  );
}
