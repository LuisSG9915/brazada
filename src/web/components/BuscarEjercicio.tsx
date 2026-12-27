import { useEffect, useState } from 'preact/hooks';
import { filterExercises } from '../../shared/exercise-library';
import { isMobility } from '../../shared/exercise-meta';
import { isCardioExercise, type CatalogExercise } from '../../shared/workout-templates';
import { useDialogFocus } from '../a11y';
import { useBackHandler } from '../back';
import { isDiscouraged, loadLibrary, type Library } from '../picked-session';
import { todayLocal } from '../today';

const PAGE = 24;

/** Elegir un ejercicio de pesas del teléfono, con los propios. Va fuera de cualquier `<form>`: Enter lo enviaría. */
export function BuscarEjercicio({
  exclude,
  onPick,
  onClose,
}: {
  exclude: string[];
  onPick: (e: CatalogExercise) => void;
  onClose: () => void;
}) {
  const ref = useDialogFocus(true, onClose);
  useBackHandler(true, onClose);
  const [lib, setLib] = useState<Library | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => {
    let active = true;
    loadLibrary(todayLocal())
      .then((l) => {
        if (active) setLib(l);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);
  const all = lib?.catalog.filter((x) => !isCardioExercise(x) && !isMobility(x.id) && !exclude.includes(x.id)) ?? [];
  const found = filterExercises(all, { q });
  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div
        ref={ref}
        class="vestidor swap"
        role="dialog"
        aria-modal="true"
        aria-label="Agregar ejercicio"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="section-head">
          <h2>Agregar ejercicio</h2>
          <button type="button" class="sheet-close" aria-label="Cerrar" onClick={onClose}>
            ×
          </button>
        </div>
        <label class="sr" for="be-q">
          Buscar ejercicio
        </label>
        <input
          id="be-q"
          value={q}
          enterKeyHint="search"
          placeholder="Buscar ejercicio"
          onInput={(e) => {
            setQ((e.target as HTMLInputElement).value);
            setLimit(PAGE);
          }}
        />
        {failed ? (
          <p class="error" role="alert">
            No se pudieron leer los ejercicios. Intenta de nuevo.
          </p>
        ) : !lib ? (
          <p class="muted" role="status">
            Buscando…
          </p>
        ) : lib.catalog.length === 0 ? (
          <p class="muted">Conéctate a internet una vez para descargar los ejercicios.</p>
        ) : (
          found.length === 0 && (
            <p class="muted" role="status">
              Ningún ejercicio coincide.
            </p>
          )
        )}
        <ul class="swap-list">
          {found.slice(0, limit).map((x) => (
            <li key={x.id}>
              <button type="button" class="player-next" onClick={() => onPick(x)}>
                {x.images[0] && <img src={x.images[0]} alt="" loading="lazy" width={72} height={48} />}
                <span>
                  <strong>{x.name}</strong>
                  <small class="muted">{x.muscle_groups.slice(0, 3).join(', ')}</small>
                  {isDiscouraged(x, lib!) && <small class="ex-warn">Hoy no conviene</small>}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {found.length > limit && (
          <button type="button" class="btn full" onClick={() => setLimit(limit + PAGE)}>
            Ver más ({found.length - limit})
          </button>
        )}
      </div>
    </div>
  );
}
