import { eachHint, eachText } from '../starting-weight-text';
import { useEffect, useRef, useState } from 'preact/hooks';
import { formatShortDateEs, isLocalDate } from '../../shared/dates';
import { isMobility } from '../../shared/exercise-meta';
import { isTimedExercise } from '../../shared/progression';
import { fmtWeight } from '../../shared/units';
import { ACTIVITY_LABEL } from '../../shared/workout-metrics';
import { parentRouteFor, navigateBack } from '../back';
import { AvisoPeso, useUsualWeights } from '../components/AvisoPeso';
import { EffortPicker } from '../components/EffortPicker';
import { nearestEffort } from '../rutina-player';
import { IconBack } from '../components/Icons';
import { useUnsavedGuard } from '../components/SalirSinGuardar';
import { SWIM_BLOCK } from '../components/WorkoutSets';
import type { Row } from '../db/local';
import { syncNow } from '../db/sync';
import { loadWorkoutEdit, saveWorkoutEdit, type EditedSets, type WorkoutEdit } from '../db/workout-edit';
import { isDetailMode } from '../detail-mode';
import { todayLocal } from '../today';
import { distanceLabel, getUnits, inputToKgText, kgTextToInput, mToSwim, swimToM, swimUnit } from '../units';

const ACTIVITIES = ['caminata', 'carrera', 'bici', 'futbol', 'cardio', 'otro'];
const STROKES = ['crol', 'dorso', 'pecho', 'mariposa', 'combinado', 'patada', 'pull', 'libre'];
const NOTES_MAX = 2000;

type Field = 'reps' | 'weight_kg' | 'rir' | 'duration_s' | 'distance_m' | 'rest_s';
/** Una serie en pantalla. `text` guarda solo lo que la persona escribió: lo demás se lee de `base`, sin conversiones. */
type Line = { key: number; id: string | null; base: Record<string, unknown>; text: Partial<Record<Field, string>> };

const text = (v: unknown) => (v == null ? '' : String(v));
const num = (v: string): number | null => (v.trim() === '' ? null : Number(v));

/** Valor de la base a lo que se muestra, en las unidades de la persona. */
const show = (f: Field, v: unknown): string =>
  v == null
    ? ''
    : f === 'weight_kg'
      ? kgTextToInput(String(v))
      : f === 'distance_m'
        ? String(mToSwim(Number(v)))
        : String(v);
const parse = (f: Field, v: string): number | null =>
  f === 'weight_kg' ? num(inputToKgText(v)) : f === 'distance_m' && num(v) != null ? swimToM(Number(v)) : num(v);

const fieldText = (l: Line, f: Field) => l.text[f] ?? show(f, l.base[f]);
const fieldValue = (l: Line, f: Field) =>
  l.text[f] === undefined ? (l.base[f] == null ? null : Number(l.base[f])) : parse(f, l.text[f]!);

/** Lo que se copia al agregar «Otra serie». */
const COPY = [
  'exercise_id',
  'block',
  'rounds',
  'reps',
  'weight_kg',
  'rir',
  'duration_s',
  'distance_m',
  'stroke',
  'rest_s',
  'send_off_s',
  'equipment',
];
const valuesOf = (l: Line): Record<string, unknown> => ({
  ...l.base,
  ...Object.fromEntries((Object.keys(l.text) as Field[]).map((f) => [f, fieldValue(l, f)])),
});

const toLines = (rows: Row[]): Line[] => rows.map((r, key) => ({ key, id: r.id, base: r, text: {} }));

const edited = (lines: Line[], loaded: Line[]): EditedSets => ({
  loaded: loaded.map((l) => l.id!),
  rows: lines.map((l) => ({
    id: l.id,
    changes: l.id
      ? Object.fromEntries((Object.keys(l.text) as Field[]).map((f) => [f, fieldValue(l, f)]))
      : valuesOf(l),
  })),
});

const whole = (v: number | null, min: number, max: number) => v != null && Number.isInteger(v) && v >= min && v <= max;

export function EditarEntreno({ id, onDone }: { id: string; onDone: () => void }) {
  const [data, setData] = useState<WorkoutEdit | null>();
  useEffect(() => {
    let off = false;
    loadWorkoutEdit(id)
      .then((d) => {
        if (!off) setData(d);
      })
      .catch(() => {
        if (!off) setData(null);
      });
    return () => {
      off = true;
    };
  }, [id]);
  const [dirty, setDirty] = useState(false);
  const { leave, dialog } = useUnsavedGuard(dirty, () =>
    navigateBack(parentRouteFor(location.pathname, location.search)),
  );
  return (
    <main class="screen-enter">
      <header class="subbar">
        <button type="button" class="back-btn" onClick={leave} aria-label="Volver">
          <IconBack size={20} />
        </button>
        <div class="subbar-title">
          <h1>Corregir entreno</h1>
        </div>
      </header>
      {data === null && (
        <p class="muted" role="status">
          Este entreno no está en tu teléfono. Conéctate y vuelve a intentar.
        </p>
      )}
      {dialog}
      {data && <Form key={id} data={data} onDone={onDone} onDirty={() => setDirty(true)} />}
    </main>
  );
}

function Form({ data, onDone, onDirty }: { data: WorkoutEdit; onDone: () => void; onDirty: () => void }) {
  const { workout: w, names } = data;
  const detail = isDetailMode();
  const units = getUnits();
  const swim = w.kind === 'swim';
  const fromWatch = w.external_id != null;
  // Versiones anteriores guardaban series vacías: ni se muestran ni se tocan.
  const [gym0] = useState(() => toLines(data.gym.filter((r) => Number(r.reps) > 0 || Number(r.duration_s) > 0)));
  const [swim0] = useState(() => toLines(data.swim));
  const [gym, setGym] = useState(gym0);
  const [laps, setLaps] = useState(swim0);
  const nextKey = useRef(1000);
  const [patch, setPatch] = useState<Record<string, unknown>>({});
  const [duration, setDuration] = useState(text(w.duration_min));
  const [moving, setMoving] = useState(text(w.moving_min));
  const [distance, setDistance] = useState(
    w.distance_m == null ? '' : swim ? String(mToSwim(Number(w.distance_m))) : String(Number(w.distance_m) / 1000),
  );
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const usual = useUsualWeights(
    gym.map((l) => String(l.base.exercise_id)),
    w.id,
  );

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    onDirty();
  }, [gym, laps, patch, touched]);

  const val = (k: string) => (k in patch ? patch[k] : w[k]);
  const put = (k: string, v: unknown) => setPatch((p) => ({ ...p, [k]: v }));
  const touch = (k: string) => setTouched((t) => new Set(t).add(k));
  const nameOf = (l: Line) => names.get(String(l.base.exercise_id)) ?? 'Ejercicio';
  const inSeconds = (l: Line) =>
    isMobility(String(l.base.exercise_id)) || isTimedExercise({ id: String(l.base.exercise_id), name: nameOf(l) });

  const change = (set: typeof setGym) => (key: number, f: Field, v: string) =>
    set((ls) => ls.map((l) => (l.key === key ? { ...l, text: { ...l.text, [f]: v } } : l)));
  const drop = (set: typeof setGym) => (key: number) => set((ls) => ls.filter((l) => l.key !== key));
  const again = (set: typeof setGym) => (key: number) =>
    set((ls) =>
      ls.flatMap((l) => {
        if (l.key !== key) return [l];
        const v = valuesOf(l);
        return [
          l,
          {
            key: nextKey.current++,
            id: null,
            base: Object.fromEntries(COPY.filter((k) => k in v).map((k) => [k, v[k]])),
            text: {},
          },
        ];
      }),
    );

  /** Primer problema, en palabras; '' si se puede guardar. */
  function problem(): string {
    if (!fromWatch) {
      const d = String(val('local_date'));
      if (!isLocalDate(d) || d > todayLocal()) return 'Elige una fecha de hoy o anterior.';
      const min = num(duration);
      if (min == null || !(min > 0) || min > 1440) return 'Escribe una duración de hasta 1440 minutos.';
      const mov = num(moving);
      if (mov != null && !(mov >= 0 && mov <= 1440)) return 'El tiempo nadando va de 0 a 1440 minutos.';
      // Unido con el reloj, un vacío se vuelve a llenar con su dato: se dice en vez de aceptarlo y que reaparezca.
      const back = (k: 'distance_m' | 'moving_min', typed: string) =>
        Boolean(w.watch_id) && w[k] != null && typed.trim() === '' && (!data.watch || data.watch[k] != null);
      if (back('distance_m', distance) || back('moving_min', moving))
        return 'Ese dato viene de tu reloj y volvería si lo dejas vacío. Escribe el correcto.';
      const dist = num(distance);
      if (dist != null && !(dist >= 0 && dist <= 500_000)) return 'Revisa la distancia.';
    }
    if ((gym0.length || swim0.length) && !gym.length && !laps.length)
      return 'Deja al menos una serie, o quita el entreno completo.';
    for (const l of gym) {
      if (l.base.block && l.base.duration_s != null) {
        if (!whole(fieldValue(l, 'duration_s'), 1, 3600)) return 'Los segundos van de 1 a 3600, sin decimales.';
        continue;
      }
      if (fieldValue(l, 'reps') == null)
        return inSeconds(l) ? 'Escribe los segundos o quita la serie.' : 'Escribe las repeticiones o quita la serie.';
      if (!whole(fieldValue(l, 'reps'), 1, 1000))
        return `${inSeconds(l) ? 'Los segundos' : 'Las repeticiones'} van de 1 a 1000, sin decimales.`;
      const kg = fieldValue(l, 'weight_kg');
      if (kg != null && !(kg >= 0 && kg <= 1000)) return `El peso máximo es ${fmtWeight(1000, units)}.`;
      if (fieldValue(l, 'rir') != null && !whole(fieldValue(l, 'rir'), 0, 10)) return 'El RIR va de 0 a 10.';
    }
    for (const l of laps) {
      if (fieldValue(l, 'reps') == null) return 'Escribe las repeticiones o quita la serie.';
      if (!whole(fieldValue(l, 'reps'), 1, 200)) return 'Las repeticiones van de 1 a 200, sin decimales.';
      if (!whole(fieldValue(l, 'distance_m'), 1, 50_000))
        return `Escribe ${units === 'imperial' ? 'cuántas yardas' : 'cuántos metros'} mide cada repetición, sin decimales.`;
      if (fieldValue(l, 'rest_s') != null && !whole(fieldValue(l, 'rest_s'), 0, 3600))
        return 'El descanso va de 0 a 3600 segundos.';
    }
    return '';
  }

  async function submit(e: Event) {
    e.preventDefault();
    if (saving.current) return;
    const p = problem();
    setError(p);
    if (p) return;
    saving.current = true;
    setBusy(true);
    const next: Record<string, unknown> = { ...patch };
    if (typeof next.notes === 'string') next.notes = next.notes.trim() || null;
    // Las conversiones solo se hacen con lo que se escribió: 5.2 km o 43.2 min no deben cambiar por abrir la pantalla.
    if (touched.has('duration')) next.duration_min = num(duration);
    if (touched.has('moving')) next.moving_min = num(moving);
    if (touched.has('distance'))
      next.distance_m =
        num(distance) == null ? null : swim ? swimToM(num(distance)!) : Math.round(num(distance)! * 1000);
    try {
      await saveWorkoutEdit(w.id, next, { gym: edited(gym, gym0), swim: edited(laps, swim0) });
    } catch (err) {
      setError(
        err instanceof Error && err.message === 'entreno_quitado'
          ? 'Este entreno ya se quitó.'
          : 'No se pudieron guardar los cambios. Intenta de nuevo.',
      );
      saving.current = false;
      setBusy(false);
      return;
    }
    void syncNow().catch(() => undefined);
    onDone();
  }

  const input = (
    label: string,
    l: Line,
    f: Field,
    set: (key: number, f: Field, v: string) => void,
    mode: 'numeric' | 'decimal' = 'numeric',
  ) => (
    <div>
      <label for={`${f}-${l.key}`}>{label.split(',')[0]}</label>
      <input
        id={`${f}-${l.key}`}
        aria-label={label}
        type="number"
        inputMode={mode}
        step="any"
        value={fieldText(l, f)}
        onInput={(e) => set(l.key, f, (e.target as HTMLInputElement).value)}
      />
    </div>
  );
  /** Número de la serie dentro de su ejercicio. */
  const nth = (l: Line, i: number) =>
    gym.slice(0, i + 1).filter((x) => x.base.exercise_id === l.base.exercise_id).length;
  const rpe = val('rpe');

  return (
    <form onSubmit={submit} noValidate>
      <section class="card">
        {fromWatch ? (
          <>
            <p class="num">
              {[
                formatShortDateEs(String(w.local_date)),
                `${Math.round(Number(w.duration_min))} min`,
                w.distance_m ? distanceLabel(Number(w.distance_m), swim) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <p class="muted">La fecha, la duración y la distancia vienen de tu reloj y no se pueden cambiar aquí.</p>
          </>
        ) : (
          <>
            <label for="ed-date">Fecha</label>
            <input
              id="ed-date"
              type="date"
              max={todayLocal()}
              value={String(val('local_date'))}
              onInput={(e) => put('local_date', (e.target as HTMLInputElement).value)}
            />
          </>
        )}
        {w.kind === 'other' && (
          <>
            <label for="ed-act">Actividad</label>
            <select
              id="ed-act"
              value={text(val('activity')) || 'otro'}
              onChange={(e) => put('activity', (e.target as HTMLSelectElement).value)}
            >
              {ACTIVITIES.map((a) => (
                <option key={a} value={a}>
                  {ACTIVITY_LABEL[a]}
                </option>
              ))}
            </select>
          </>
        )}
        {swim && (
          <>
            <label for="ed-stroke">Estilo principal</label>
            <select
              id="ed-stroke"
              value={text(val('stroke'))}
              onChange={(e) => put('stroke', (e.target as HTMLSelectElement).value || null)}
            >
              <option value="">Sin indicar</option>
              {STROKES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </>
        )}
        {!fromWatch && (
          <div class="grid2">
            <div>
              <label for="ed-dur">Duración (min)</label>
              <input
                id="ed-dur"
                type="number"
                inputMode="decimal"
                step="any"
                value={duration}
                onInput={(e) => {
                  touch('duration');
                  setDuration((e.target as HTMLInputElement).value);
                }}
              />
            </div>
            {swim && (
              <div>
                <label for="ed-mov">Tiempo nadando (min)</label>
                <input
                  id="ed-mov"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={moving}
                  onInput={(e) => {
                    touch('moving');
                    setMoving((e.target as HTMLInputElement).value);
                  }}
                />
              </div>
            )}
            {w.kind !== 'gym' && !laps.length && !swim0.length && (
              <div>
                <label for="ed-dist">{swim ? `Distancia (${swimUnit()})` : 'Distancia (km)'}</label>
                <input
                  id="ed-dist"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={distance}
                  onInput={(e) => {
                    touch('distance');
                    setDistance((e.target as HTMLInputElement).value);
                  }}
                />
              </div>
            )}
          </div>
        )}
      </section>

      {(gym0.length > 0 || swim0.length > 0) && (
        <section class="card" aria-label="Series">
          {gym.map((l, i) => {
            const name = nameOf(l);
            const at = `${name}, serie ${nth(l, i)}`;
            const timed = l.base.block && l.base.duration_s != null;
            return (
              <fieldset key={l.key} class="set">
                <legend>
                  {name} · serie {nth(l, i)}
                </legend>
                {timed ? (
                  input(`Segundos, ${at}`, l, 'duration_s', change(setGym))
                ) : inSeconds(l) ? (
                  input(`Segundos, ${at}`, l, 'reps', change(setGym))
                ) : (
                  <div class={detail ? 'grid3' : 'grid2'}>
                    {input(`Reps, ${at}`, l, 'reps', change(setGym))}
                    {input(
                      `${units === 'imperial' ? 'Lb' : 'Kg'}${eachText(String(l.base.exercise_id))}, ${at}`,
                      l,
                      'weight_kg',
                      change(setGym),
                      'decimal',
                    )}
                    {detail && input(`RIR, ${at}`, l, 'rir', change(setGym))}
                  </div>
                )}
                {!timed && !inSeconds(l) && nth(l, i) === 1 && eachText(String(l.base.exercise_id)) && (
                  <p class="muted field-hint">{eachHint(String(l.base.exercise_id))}</p>
                )}
                {!timed && !inSeconds(l) && (
                  <AvisoPeso kg={fieldValue(l, 'weight_kg')} usual={usual.get(String(l.base.exercise_id))} />
                )}
                <div class="item-row">
                  <button
                    type="button"
                    class="link"
                    aria-label={`Otra serie de ${name}`}
                    onClick={() => again(setGym)(l.key)}
                  >
                    Otra serie
                  </button>
                  <button
                    type="button"
                    class="link alert"
                    aria-label={`Quitar serie ${nth(l, i)} de ${name}`}
                    onClick={() => drop(setGym)(l.key)}
                  >
                    Quitar serie
                  </button>
                </div>
              </fieldset>
            );
          })}
          {laps.map((l, i) => (
            <fieldset key={l.key} class="set">
              <legend>
                {SWIM_BLOCK[String(l.base.block)] ?? 'Serie'} · serie {i + 1}
                {l.base.stroke ? ` · ${l.base.stroke}` : ''}
              </legend>
              <div class="grid3">
                {input(`Repeticiones, serie ${i + 1}`, l, 'reps', change(setLaps))}
                {input(
                  `${units === 'imperial' ? 'Yardas' : 'Metros'}, serie ${i + 1}`,
                  l,
                  'distance_m',
                  change(setLaps),
                )}
                {input(`Descanso (s), serie ${i + 1}`, l, 'rest_s', change(setLaps))}
              </div>
              <div class="item-row">
                <button
                  type="button"
                  class="link"
                  aria-label={`Otra serie como la ${i + 1}`}
                  onClick={() => again(setLaps)(l.key)}
                >
                  Otra serie
                </button>
                <button
                  type="button"
                  class="link alert"
                  aria-label={`Quitar serie ${i + 1}`}
                  onClick={() => drop(setLaps)(l.key)}
                >
                  Quitar serie
                </button>
              </div>
            </fieldset>
          ))}
        </section>
      )}

      <section class="card">
        <EffortPicker value={rpe == null ? null : nearestEffort(Number(rpe))} onChange={(v) => put('rpe', v)} />
      </section>
      <section class="card">
        <label for="ed-notes">Notas</label>
        <textarea
          id="ed-notes"
          rows={2}
          maxLength={NOTES_MAX}
          value={text(val('notes'))}
          onInput={(e) => put('notes', (e.target as HTMLTextAreaElement).value)}
        />
      </section>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      <button class="btn primary full" disabled={busy}>
        Guardar cambios
      </button>
    </form>
  );
}
