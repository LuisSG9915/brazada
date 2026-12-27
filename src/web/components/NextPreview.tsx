import { useState } from 'preact/hooks';
import { howTo } from '../../shared/exercise-howto';
import { videoOf } from '../../shared/exercise-videos';
import { animationOf } from '../exercise-anim';
import { ExerciseImages } from './ExerciseImages';
import { HowToSteps } from './HowToSteps';

/** Cómo se hace el ejercicio que sigue, sin salir del descanso ni parar el reloj. */
export function NextPreview({
  id,
  name,
  images,
  startOpen,
  clock,
}: {
  id: string;
  name: string;
  images: string[];
  startOpen: boolean;
  /** Va aquí también: con la vista previa abierta, el reloj grande queda arriba de la pantalla. */
  clock: string;
}) {
  const [open, setOpen] = useState(startOpen);
  if (!images.length && !videoOf(id) && !animationOf(id) && !howTo(id)) return null;
  return (
    <div class="rest-preview">
      <button
        type="button"
        class="btn full"
        aria-expanded={open}
        aria-label={`${open ? 'Ocultar' : 'Ver'} cómo se hace ${name}`}
        onClick={() => setOpen(!open)}
      >
        {open ? 'Ocultar cómo se hace' : 'Ver cómo se hace'}
      </button>
      {open && (
        <>
          <p class="num muted">{clock}</p>
          <ExerciseImages id={id} name={name} images={images} photosToggle />
          <HowToSteps id={id} name={name} />
        </>
      )}
    </div>
  );
}
