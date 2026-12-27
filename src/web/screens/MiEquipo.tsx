import { useEffect, useState } from 'preact/hooks';
import { withAdvice, type GearAdvice } from '../../shared/gear-advice';
import {
  BENCHES,
  EMPTY_GEAR,
  EXTRAS,
  resolveGear,
  sameKg,
  type Extra,
  type HomeGear,
  type Weights,
} from '../../shared/home-gear';
import type { TrainingProfile } from '../../shared/training-profile';
import { weightIn, weightOut, weightUnit } from '../../shared/units';
import { navigateBack } from '../back';
import { IconBack, IconCheck } from '../components/Icons';
import { ComprasEquipo } from '../components/ComprasEquipo';
import { fetchTrainingProfile, saveHomeGear } from '../training-profile';
import { getUnits } from '../units';

const BENCH_LABEL: Record<(typeof BENCHES)[number], string> = {
  no: 'No tengo',
  plano: 'Plano',
  inclinable: 'Inclinable',
};
const EXTRA_LABEL: Record<Extra, string> = {
  anclaje: 'Anclaje para puerta',
  pelota_grande: 'Pelota grande',
  balon: 'Balón medicinal',
  rueda: 'Rueda abdominal',
  cajon: 'Cajón o escalón firme',
  cuerda: 'Cuerda para saltar',
};
const MIN_KG = 0.5;
const MAX_KG = 100;
const MAX_ITEMS = 30;

type Count = 1 | 2;
/** Lo que se está escribiendo de un tipo de pesa, en la unidad de la pantalla. */
type Draft = {
  fixed: Weights['fixed'];
  kg: string;
  count: Count;
  adjustable: boolean;
  min: string;
  max: string;
  step: string;
  adjCount: Count;
};
type Form = {
  dumbbells: boolean;
  kettlebells: boolean;
  bands: boolean;
  mat: boolean;
  bench: HomeGear['bench'];
  extras: Extra[];
  d: Draft;
  k: Draft;
};

const numIn = (v: string) => {
  const n = Number(v.trim().replace(',', '.'));
  return v.trim() !== '' && Number.isFinite(n) ? weightIn(n, getUnits()) : null;
};
const inRange = (kg: number | null): kg is number => kg != null && kg >= MIN_KG && kg <= MAX_KG;
const rangeText = () => {
  const s = getUnits();
  return `entre ${s === 'metric' ? MIN_KG : 1.5} y ${Math.floor(weightOut(MAX_KG, s))} ${weightUnit(s)}`;
};

const toDraft = (w: Weights): Draft => {
  const show = (kg: number | undefined) => (kg == null ? '' : String(weightOut(kg, getUnits())));
  return {
    fixed: [...w.fixed].sort((a, b) => a.kg - b.kg),
    kg: '',
    count: 2,
    adjustable: w.adjustable != null,
    min: show(w.adjustable?.min_kg),
    max: show(w.adjustable?.max_kg),
    step: show(w.adjustable?.step_kg),
    adjCount: w.adjustable?.count ?? 2,
  };
};

function toForm(tp: TrainingProfile): Form {
  const casa = new Set(tp.equipment.casa);
  const g = resolveGear(tp);
  const saved = tp.equipment.casa_detalle;
  const none: Weights = { fixed: [], adjustable: null };
  return {
    dumbbells: casa.has('mancuernas'),
    kettlebells: casa.has('kettlebell'),
    bands: casa.has('ligas'),
    mat: casa.has('tapete'),
    bench: g.bench,
    extras: g.extras,
    // Lo desmarcado conserva sus pesos por si lo vuelve a marcar.
    d: toDraft(saved?.dumbbells ?? none),
    k: toDraft(saved?.kettlebells ?? none),
  };
}

/** Agrega el peso escrito; devuelve qué está mal, si algo. */
function addWeight(d: Draft): Draft | string {
  const kg = numIn(d.kg);
  if (!inRange(kg)) return `Escribe un peso ${rangeText()}.`;
  if (d.fixed.some((f) => sameKg(f.kg, kg))) return 'Ya agregaste ese peso.';
  if (d.fixed.length >= MAX_ITEMS) return `Puedes guardar hasta ${MAX_ITEMS} pesos.`;
  return { ...d, kg: '', fixed: [...d.fixed, { kg, count: d.count }].sort((a, b) => a.kg - b.kg) };
}

function readWeights(d: Draft): Weights | string {
  const all = d.kg.trim() ? addWeight(d) : d;
  if (typeof all === 'string') return all;
  if (!d.adjustable) return { fixed: all.fixed, adjustable: null };
  const [min_kg, max_kg, step_kg] = [numIn(d.min), numIn(d.max), numIn(d.step)];
  if (!inRange(min_kg) || !inRange(max_kg)) return `En las ajustables, escribe mínimo y máximo ${rangeText()}.`;
  if (min_kg >= max_kg) return 'En las ajustables, el mínimo debe ser menor que el máximo.';
  if (step_kg == null || step_kg < 0.25 || step_kg > 50) return 'En las ajustables, escribe de cuánto en cuánto sube.';
  return { fixed: all.fixed, adjustable: { min_kg, max_kg, step_kg, count: d.adjCount } };
}

type Save = { casa: string[]; casa_detalle: HomeGear };
function readForm(f: Form): Save | { at: 'd' | 'k'; error: string } {
  // Lo desmarcado no se usa, pero sus pesos se guardan por si se vuelve a marcar.
  const kept = (x: Draft): Weights => {
    const w = readWeights({ ...x, kg: '' });
    return typeof w === 'string' ? { fixed: x.fixed, adjustable: null } : w;
  };
  const d = f.dumbbells ? readWeights(f.d) : kept(f.d);
  if (typeof d === 'string') return { at: 'd', error: d };
  const k = f.kettlebells ? readWeights(f.k) : kept(f.k);
  if (typeof k === 'string') return { at: 'k', error: k };
  const ball = f.extras.some((x) => x === 'pelota_grande' || x === 'balon');
  return {
    casa: [
      ...(f.bands ? ['ligas'] : []),
      ...(f.dumbbells ? ['mancuernas'] : []),
      ...(f.kettlebells ? ['kettlebell'] : []),
      ...(ball ? ['pelota'] : []),
      ...(f.mat ? ['tapete'] : []),
    ],
    casa_detalle: {
      bench: f.bench,
      extras: EXTRAS.filter((x) => f.extras.includes(x) && (x !== 'anclaje' || f.bands)),
      dumbbells: d,
      kettlebells: k,
    },
  };
}

const NOT_SAVED = 'No se pudo guardar. Revisa tu conexión e intenta de nuevo; lo que escribiste sigue aquí.';

/** La compra recién marcada, también en lo que se está editando. */
function formWith(f: Form, x: GearAdvice): Form {
  if (x.kind === 'equipo') {
    if (x.item === 'ligas') return { ...f, bands: true };
    if (x.item === 'banco_plano') return { ...f, bench: 'plano' };
    if (x.item === 'banco_inclinable') return { ...f, bench: 'inclinable' };
    return f.extras.includes(x.item) ? f : { ...f, extras: [...f.extras, x.item] };
  }
  const key = x.equip === 'mancuernas' ? 'd' : 'k';
  const count: Count = x.kind === 'par' ? 2 : x.count;
  const fixed = [...f[key].fixed.filter((w) => !sameKg(w.kg, x.kg)), { kg: x.kg, count }].sort((a, b) => a.kg - b.kg);
  return { ...f, [key === 'd' ? 'dumbbells' : 'kettlebells']: true, [key]: { ...f[key], fixed } };
}

function Chip({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  return (
    <label class={on ? 'chip on' : 'chip'}>
      <input type="checkbox" class="sr" checked={on} onChange={onToggle} />
      {label}
    </label>
  );
}

function WeightsEditor({
  id,
  one,
  many,
  value,
  error,
  onChange,
  onError,
}: {
  id: string;
  one: string;
  many: string;
  value: Draft;
  error: string;
  onChange: (d: Draft) => void;
  onError: (msg: string) => void;
}) {
  const unit = weightUnit(getUnits());
  const set = (patch: Partial<Draft>) => {
    onError('');
    onChange({ ...value, ...patch });
  };
  function add() {
    const next = addWeight(value);
    if (typeof next === 'string') onError(next);
    else set(next);
  }
  const countSelect = (label: string, now: Count, pick: (c: Count) => void) => (
    <select
      aria-label={label}
      value={String(now)}
      onChange={(e) => pick((e.target as HTMLSelectElement).value === '1' ? 1 : 2)}
    >
      <option value="2">Tengo dos</option>
      <option value="1">Tengo una</option>
    </select>
  );
  const field = (key: 'min' | 'max' | 'step', label: string) => (
    <div>
      <label for={`${id}-${key}`}>{`${label} (${unit})`}</label>
      <input
        id={`${id}-${key}`}
        type="number"
        inputMode="decimal"
        step="any"
        value={value[key]}
        onInput={(e) => set({ [key]: (e.target as HTMLInputElement).value })}
      />
    </div>
  );
  return (
    <div class="gear-weights">
      {value.fixed.length > 0 && (
        <ul class="gear-list" role="list">
          {value.fixed.map((f) => {
            const text = `${weightOut(f.kg, getUnits())} ${unit}`;
            return (
              <li key={f.kg}>
                <span class="num">{`${text} ×${f.count}`}</span>
                <button
                  type="button"
                  class="link alert"
                  aria-label={`Quitar ${text}`}
                  onClick={() => set({ fixed: value.fixed.filter((x) => x !== f) })}
                >
                  Quitar
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <label for={`${id}-kg`}>{`Peso de cada ${one} (${unit})`}</label>
      <div class="gear-add">
        <input
          id={`${id}-kg`}
          type="number"
          inputMode="decimal"
          step="any"
          value={value.kg}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onInput={(e) => set({ kg: (e.target as HTMLInputElement).value })}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            add();
          }}
        />
        {countSelect(`Cuántas ${many}`, value.count, (count) => set({ count }))}
        <button type="button" class="btn" aria-label={`Agregar peso de ${one}`} onClick={add}>
          Agregar
        </button>
      </div>
      {error && (
        <p id={`${id}-error`} class="error" role="alert">
          {error}
        </p>
      )}
      <label class="switch-row">
        <input
          type="checkbox"
          checked={value.adjustable}
          onChange={(e) => set({ adjustable: (e.target as HTMLInputElement).checked })}
        />{' '}
        También tengo {many} ajustables
      </label>
      {value.adjustable && (
        <>
          <div class="grid3">
            {field('min', 'Mínimo')}
            {field('max', 'Máximo')}
            {field('step', 'Sube de')}
          </div>
          {countSelect(`Cuántas ${many} ajustables`, value.adjCount, (adjCount) => set({ adjCount }))}
        </>
      )}
    </div>
  );
}

/** Lo que hay en casa: decide qué ejercicios y qué pesos se sugieren. */
export function MiEquipo() {
  const [tp, setTp] = useState<TrainingProfile | null | undefined>(undefined);
  const [form, setForm] = useState<Form | null>(null);
  const [errors, setErrors] = useState<{ d: string; k: string }>({ d: '', k: '' });
  const [failed, setFailed] = useState('');
  /** `added`: se guardó una compra, pero quedan otros cambios sin guardar. */
  const [saved, setSaved] = useState<false | 'all' | 'added'>(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchTrainingProfile().then((p) => {
      if (!active) return;
      setTp(p);
      if (p) setForm(toForm(p));
    });
    return () => {
      active = false;
    };
  }, []);

  const edit = (patch: Partial<Form>) => {
    setSaved(false);
    setDirty(true);
    setForm((f) => f && { ...f, ...patch });
  };

  async function submit() {
    if (!form || busy) return;
    setFailed('');
    const data = readForm(form);
    if ('error' in data) {
      setErrors({ d: '', k: '', [data.at]: data.error });
      return;
    }
    setErrors({ d: '', k: '' });
    setBusy(true);
    try {
      const next = await saveHomeGear(data);
      setTp(next);
      setForm(toForm(next));
      setDirty(false);
      setSaved('all');
    } catch {
      setFailed(NOT_SAVED);
    } finally {
      setBusy(false);
    }
  }

  /** Lo guarda de una vez, sobre lo ya guardado: lo que se está escribiendo sigue sin guardar y no se pierde. */
  async function have(x: GearAdvice) {
    if (!tp || busy) return;
    setFailed('');
    setSaved(false);
    setBusy(true);
    try {
      const casa_detalle = tp.equipment.casa_detalle ?? { ...EMPTY_GEAR, extras: resolveGear(tp).extras };
      const next = await saveHomeGear(withAdvice({ casa: tp.equipment.casa, casa_detalle }, x));
      setTp(next);
      setForm((f) => f && formWith(f, x));
      setSaved(dirty ? 'added' : 'all');
    } catch {
      setFailed(NOT_SAVED);
    } finally {
      setBusy(false);
    }
  }

  const extra = (x: Extra) =>
    form && (
      <Chip
        key={x}
        label={EXTRA_LABEL[x]}
        on={form.extras.includes(x)}
        onToggle={() =>
          edit({ extras: form.extras.includes(x) ? form.extras.filter((y) => y !== x) : [...form.extras, x] })
        }
      />
    );

  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          class="back-btn"
          href="/perfil"
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            navigateBack('/perfil');
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Mi equipo</h1>
        </div>
      </header>
      {tp === undefined && (
        <p class="muted" role="status">
          Cargando…
        </p>
      )}
      {tp === null && <p class="muted">Conéctate a internet para ver y editar tu equipo.</p>}
      {tp && form && (
        <>
          <p class="muted">En casa solo te sugerimos ejercicios y pesos que tengas aquí.</p>
          {!tp.activities.includes('casa') && (
            <p class="muted field-hint">
              Se usa cuando entrenas en casa. <a href="/perfil/entrenamiento">Marca «En casa» en tu entrenamiento</a>.
            </p>
          )}
          <section class="card" aria-labelledby="eq-mancuernas">
            <h2 id="eq-mancuernas">Mancuernas</h2>
            <div class="chips">
              <Chip
                label="Tengo mancuernas"
                on={form.dumbbells}
                onToggle={() => edit({ dumbbells: !form.dumbbells })}
              />
            </div>
            {form.dumbbells && (
              <WeightsEditor
                id="eq-d"
                one="mancuerna"
                many="mancuernas"
                value={form.d}
                error={errors.d}
                onChange={(d) => edit({ d })}
                onError={(d) => setErrors((e) => ({ ...e, d }))}
              />
            )}
          </section>
          <section class="card" aria-labelledby="eq-banco">
            <h2 id="eq-banco">Banco</h2>
            <div class="chips" role="radiogroup" aria-labelledby="eq-banco">
              {BENCHES.map((b) => (
                <label key={b} class={form.bench === b ? 'chip on' : 'chip'}>
                  <input
                    type="radio"
                    name="eq-banco"
                    class="sr"
                    checked={form.bench === b}
                    onChange={() => edit({ bench: b })}
                  />
                  {BENCH_LABEL[b]}
                </label>
              ))}
            </div>
          </section>
          <section class="card" aria-labelledby="eq-otros">
            <h2 id="eq-otros">Otros</h2>
            <div class="chips">
              <Chip label="Ligas" on={form.bands} onToggle={() => edit({ bands: !form.bands })} />
              {form.bands && extra('anclaje')}
              <Chip
                label="Kettlebell"
                on={form.kettlebells}
                onToggle={() => edit({ kettlebells: !form.kettlebells })}
              />
              {extra('pelota_grande')}
              {extra('balon')}
              <Chip label="Tapete" on={form.mat} onToggle={() => edit({ mat: !form.mat })} />
              {extra('rueda')}
              {extra('cajon')}
              {extra('cuerda')}
            </div>
            {form.kettlebells && (
              <WeightsEditor
                id="eq-k"
                one="kettlebell"
                many="kettlebells"
                value={form.k}
                error={errors.k}
                onChange={(k) => edit({ k })}
                onError={(k) => setErrors((e) => ({ ...e, k }))}
              />
            )}
          </section>
          {failed && (
            <p class="error" role="alert">
              {failed}
            </p>
          )}
          {saved && (
            <p class="status-ok" role="status">
              <IconCheck size={16} />
              <span>
                {saved === 'all'
                  ? 'Equipo guardado.'
                  : 'Se agregó a tu equipo. Aún faltan por guardar tus otros cambios.'}
              </span>
            </p>
          )}
          <button type="button" class="btn primary full" disabled={busy} onClick={() => void submit()}>
            Guardar equipo
          </button>
          <ComprasEquipo tp={tp} busy={busy} onHave={(x) => void have(x)} />
        </>
      )}
    </main>
  );
}
