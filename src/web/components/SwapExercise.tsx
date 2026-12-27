import { useEffect, useState } from 'preact/hooks';
import type { SuggestedGymExercise, SuggestedWorkout } from '../../shared/workout-templates';
import { useBackHandler } from '../back';
import { startingWeight } from '../starting-weight-text';
import { loadSwapOptions } from '../swap-options';
import { EQUIP_LABEL } from './TrainingProfileForm';
import { useDialogFocus } from '../a11y';

const equipment = (place?: string | null) =>
  !place || place === 'casa' ? 'Sin equipo' : (EQUIP_LABEL[place] ?? 'Gimnasio');

/** Elegir otro ejercicio a media rutina, p. ej. si la máquina está ocupada. */
export function SwapExercise({
  date,
  workout,
  current,
  left,
  onPick,
  onClose,
}: {
  date: string;
  workout: SuggestedWorkout;
  current: SuggestedGymExercise;
  left: number;
  onPick: (e: SuggestedGymExercise) => void;
  onClose: () => void;
}) {
  const ref = useDialogFocus(true, onClose);
  useBackHandler(true, onClose);
  const [options, setOptions] = useState<SuggestedGymExercise[] | null>(null);
  useEffect(() => {
    let active = true;
    loadSwapOptions(date, workout, current)
      .catch(() => [])
      .then((o) => {
        if (active) setOptions(o);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div
        ref={ref}
        class="vestidor swap"
        role="dialog"
        aria-modal="true"
        aria-label="Cambiar ejercicio"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="section-head">
          <h2>Cambiar ejercicio</h2>
          <button type="button" class="sheet-close" aria-label="Cerrar" onClick={onClose}>
            ×
          </button>
        </div>
        <p class="muted">
          En lugar de {current.name}, {left === 1 ? 'para la serie que falta' : `para las ${left} series que faltan`}.
        </p>
        {options == null ? (
          <p class="muted" role="status">
            Buscando…
          </p>
        ) : options.length === 0 ? (
          <p role="status">No encontré otro parecido con tu equipo. Puedes saltar este ejercicio.</p>
        ) : (
          <ul class="swap-list">
            {options.map((o) => (
              <li key={o.exercise_id}>
                <button type="button" class="player-next" onClick={() => onPick(o)}>
                  {o.images[0] && <img src={o.images[0]} alt="" width={72} height={48} />}
                  <span>
                    <strong>{o.name}</strong>
                    <small class="muted">
                      {[
                        current.swapped_from === o.exercise_id && 'El de tu rutina',
                        equipment(o.place),
                        startingWeight(o)?.short,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
