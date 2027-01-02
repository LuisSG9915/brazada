import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { HABIT_NAME_MAX, HABIT_UNIT_MAX, type Habit, type HabitKind, type HabitPreset } from '../../shared/habits';
import { useBackHandler } from '../back';
import { deleteHabit, setHabitStatus, updateHabit, type HabitInput } from '../db/habits';
import { habitGoal } from './HabitControl';

const val = (e: Event) => (e.target as HTMLInputElement).value;
const num = (v: string) => (v.trim() === '' ? null : Number(v));
const KINDS: [HabitKind, string][] = [
  ['check', 'Sí o no'],
  ['min', 'Al menos'],
  ['max', 'Máximo'],
];

/** Hoja modal nativa; Atrás la cierra antes que la pantalla. Solo se monta mientras está abierta. */
function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement | null>(null);
  useBackHandler(true, onClose);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof el.showModal === 'function') el.showModal();
    else el.setAttribute('open', '');
  }, []);
  return (
    <dialog
      ref={ref}
      class="breath-sheet"
      aria-label={title}
      onClose={onClose}
      {...({ closedby: 'any' } as Record<string, unknown>)}
    >
      <div class="breath-sheet-inner">
        <div class="breath-sheet-head">
          <h2>{title}</h2>
          <button type="button" class="icon-btn" aria-label="Cerrar" onClick={onClose}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

const Problem = ({ text }: { text: string }) =>
  text ? (
    <p class="error" role="alert">
      {text}
    </p>
  ) : null;

const message = (e: unknown) => (e instanceof Error ? e.message : 'No se pudo guardar.');

export function PresetChips({ presets, onPick }: { presets: HabitPreset[]; onPick: (p: HabitPreset) => void }) {
  return (
    <div class="chips">
      {presets.map((p) => (
        <button key={p.name} type="button" class="chip" aria-label={`Agregar ${p.name}`} onClick={() => onPick(p)}>
          {p.name}
        </button>
      ))}
    </div>
  );
}

export function AddHabitSheet({
  presets,
  onAdd,
  onClose,
}: {
  presets: HabitPreset[];
  /** Rechaza con el texto que se muestra en la hoja. */
  onAdd: (input: HabitInput) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<HabitKind>('check');
  const [target, setTarget] = useState('');
  const [unit, setUnit] = useState('');
  const [error, setError] = useState('');
  const add = (input: HabitInput) => {
    setError('');
    void onAdd(input).catch((e: unknown) => setError(message(e)));
  };
  const preview =
    name.trim() &&
    (kind === 'check' || num(target) != null) &&
    habitGoal({ id: '', name, kind, target: num(target), unit, source: 'manual', status: 'activo' });
  return (
    <Sheet title="Agregar un hábito" onClose={onClose}>
      {presets.length > 0 && (
        <>
          <p class="muted breath-sheet-note">Elige una idea o escribe el tuyo.</p>
          <PresetChips presets={presets} onPick={add} />
        </>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          add({ name, kind, target: num(target), unit, source: 'manual' });
        }}
      >
        <label for="hab-name">Nombre</label>
        <input
          id="hab-name"
          maxLength={HABIT_NAME_MAX}
          value={name}
          placeholder="Leer, meditar, tiempo en redes…"
          onInput={(e) => setName(val(e))}
        />
        <p class="habit-kinds-label">Cómo lo mides</p>
        <div class="chips habit-kinds" role="group" aria-label="Cómo lo mides">
          {KINDS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              class={kind === k ? 'chip on' : 'chip'}
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
            >
              {label}
            </button>
          ))}
        </div>
        {kind !== 'check' && (
          <div class="grid2">
            <div>
              <label for="hab-target">Cantidad</label>
              <input
                id="hab-target"
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={target}
                onInput={(e) => setTarget(val(e))}
              />
            </div>
            <div>
              <label for="hab-unit">Unidad</label>
              <input
                id="hab-unit"
                maxLength={HABIT_UNIT_MAX}
                value={unit}
                placeholder="min, vasos…"
                onInput={(e) => setUnit(val(e))}
              />
            </div>
          </div>
        )}
        {preview && (
          <p class="muted">
            Lo verás así: <strong>{name.trim()}</strong>, {preview.charAt(0).toLowerCase() + preview.slice(1)}
            {' al día.'}
          </p>
        )}
        <Problem text={error} />
        <button class="btn primary full">Agregar a mis hábitos</button>
      </form>
    </Sheet>
  );
}

export function EditHabitSheet({
  habit: h,
  onSaved,
  onClose,
}: {
  habit: Habit;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(h.name);
  const [target, setTarget] = useState(String(h.target ?? ''));
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const run = (f: () => Promise<void>) => {
    setError('');
    void f()
      .then(() => {
        onSaved();
        onClose();
      })
      .catch((e: unknown) => setError(message(e)));
  };
  return (
    <Sheet title="Editar hábito" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(() => updateHabit(h, { name, target: num(target) }));
        }}
      >
        <label for="hab-name">Nombre</label>
        <input id="hab-name" maxLength={HABIT_NAME_MAX} value={name} onInput={(e) => setName(val(e))} />
        {h.kind !== 'check' && (
          <>
            <label for="hab-target">
              {h.kind === 'max' ? 'Máximo' : 'Mínimo'} por día{h.unit ? ` (${h.unit})` : ''}
            </label>
            <input
              id="hab-target"
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={target}
              onInput={(e) => setTarget(val(e))}
            />
          </>
        )}
        <Problem text={error} />
        <button class="btn primary full">Guardar cambios</button>
      </form>
      <div class="goal-actions">
        <button type="button" class="btn" onClick={() => run(() => setHabitStatus(h, 'archivado'))}>
          Archivar
        </button>
        {confirm ? (
          <>
            <button type="button" class="link alert" onClick={() => run(() => deleteHabit(h))}>
              Sí, eliminar con sus registros
            </button>
            <button type="button" class="link" onClick={() => setConfirm(false)}>
              Cancelar
            </button>
          </>
        ) : (
          <button type="button" class="link alert" onClick={() => setConfirm(true)}>
            Eliminar
          </button>
        )}
      </div>
    </Sheet>
  );
}
