import { useEffect, useState } from 'preact/hooks';
import { EXERCISE_NAME_MAX, OWN_MUSCLES, OWN_PLACES, type OwnExerciseInput } from '../../shared/own-exercises';
import { PLACE_OPTIONS } from '../../shared/exercise-library';
import { apiJson } from '../api';
import { localDb } from '../db/local';

export type OwnExercise = {
  id: string;
  name: string;
  muscle_groups: string[];
  place: string | null;
  images: string[];
  owner: 'mio';
};

const val = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const PLACE = new Map(PLACE_OPTIONS);

/** Crea o cambia un ejercicio propio. Necesita conexión: las series que lo usen deben encontrarlo en el servidor. */
export function OwnExerciseForm({
  initial,
  name: suggested = '',
  onSaved,
}: {
  initial?: OwnExercise;
  name?: string;
  onSaved: (x: OwnExercise) => void;
}) {
  const uid = initial?.id ?? 'nuevo';
  const [name, setName] = useState(initial?.name ?? suggested);
  const [muscle, setMuscle] = useState(initial?.muscle_groups[0] ?? 'pecho');
  const [place, setPlace] = useState(initial?.place ?? 'gimnasio');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Sin <form>: se usa dentro del formulario del entreno, y anidarlos lo enviaría.
  async function submit() {
    if (busy) return;
    if (name.trim().length < 2) {
      setError('Escribe el nombre del ejercicio.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const body = { name: name.trim(), muscle, place } as OwnExerciseInput;
      const x = await apiJson<OwnExercise>(`/api/exercises${initial ? `/${encodeURIComponent(initial.id)}` : ''}`, {
        method: initial ? 'PUT' : 'POST',
        body: JSON.stringify(body),
      });
      await localDb.exercises.put({ ...x });
      onSaved(x);
    } catch (e) {
      const code = (e as { body?: { error?: string } | null }).body?.error;
      setError(
        code === 'ejercicio_repetido'
          ? 'Ya tienes un ejercicio con ese nombre.'
          : code === 'demasiados_ejercicios'
            ? 'Llegaste al máximo de 100 ejercicios propios.'
            : 'No se pudo guardar. Necesitas conexión.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div class="own-exercise" role="group" aria-label={initial ? `Cambiar ${initial.name}` : 'Crear ejercicio'}>
      <label for={`oe-n-${uid}`}>Nombre</label>
      <input
        id={`oe-n-${uid}`}
        maxLength={EXERCISE_NAME_MAX}
        value={name}
        onInput={(e) => setName(val(e))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void submit();
          }
        }}
      />
      <div class="grid2">
        <div>
          <label for={`oe-m-${uid}`}>Músculo</label>
          <select id={`oe-m-${uid}`} value={muscle} onChange={(e) => setMuscle(val(e))}>
            {OWN_MUSCLES.map((m) => (
              <option key={m} value={m}>
                {cap(m)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label for={`oe-p-${uid}`}>Equipo</label>
          <select id={`oe-p-${uid}`} value={place} onChange={(e) => setPlace(val(e))}>
            {OWN_PLACES.map((p) => (
              <option key={p} value={p}>
                {p === 'casa' ? 'Sin equipo' : PLACE.get(p)}
              </option>
            ))}
          </select>
        </div>
      </div>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      <button type="button" class="btn full" disabled={busy} onClick={() => void submit()}>
        {busy ? 'Guardando…' : initial ? 'Guardar cambios' : 'Crear ejercicio'}
      </button>
    </div>
  );
}

/** Lista para crear, cambiar y quitar ejercicios propios. */
export function OwnExercises({ onChange }: { onChange: () => void }) {
  const [list, setList] = useState<OwnExercise[]>([]);
  const [open, setOpen] = useState('');
  const [error, setError] = useState('');
  const load = async () =>
    setList(
      ((await localDb.exercises.toArray()) as unknown as (OwnExercise & { archived?: boolean })[])
        .filter((x) => x.owner === 'mio' && !x.archived)
        .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    );
  useEffect(() => {
    void load().catch(() => undefined);
  }, []);
  const changed = () => {
    setOpen('');
    void load();
    onChange();
  };

  async function archive(x: OwnExercise) {
    setError('');
    try {
      await apiJson(`/api/exercises/${encodeURIComponent(x.id)}`, { method: 'DELETE' });
      await localDb.exercises.update(x.id, { archived: true });
      changed();
    } catch {
      setError('No se pudo quitar. Necesitas conexión.');
    }
  }

  return (
    <details class="card more">
      <summary>Tus ejercicios{list.length ? ` (${list.length})` : ''}</summary>
      <p class="muted">
        Úsalos al registrar un entreno y en tus metas de fuerza. No entran en la rutina sugerida, porque no sabemos si
        te convienen con dolor o cansancio.
      </p>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      <ul class="week-goals-list">
        {list.map((x) => (
          <li key={x.id}>
            <strong>{x.name}</strong> <span class="muted">{x.muscle_groups.join(', ')}</span>
            {open === x.id && <OwnExerciseForm initial={x} onSaved={changed} />}
            {open === `quitar:${x.id}` ? (
              <div class="goal-actions">
                <button type="button" class="link alert" onClick={() => void archive(x)}>
                  Sí, quitar
                </button>
                <button type="button" class="link" onClick={() => setOpen('')}>
                  No
                </button>
                <span class="muted">Tu historial se conserva.</span>
              </div>
            ) : (
              <div class="goal-actions">
                <button
                  type="button"
                  class="link"
                  aria-label={`Cambiar ${x.name}`}
                  onClick={() => setOpen(open === x.id ? '' : x.id)}
                >
                  Cambiar
                </button>
                <button
                  type="button"
                  class="link alert"
                  aria-label={`Quitar ${x.name}`}
                  onClick={() => setOpen(`quitar:${x.id}`)}
                >
                  Quitar
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {open === 'nuevo' ? (
        <OwnExerciseForm onSaved={changed} />
      ) : (
        <button type="button" class="btn full" onClick={() => setOpen('nuevo')}>
          Crear ejercicio
        </button>
      )}
    </details>
  );
}
