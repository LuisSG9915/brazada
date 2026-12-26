import { useEffect, useState } from 'preact/hooks';
import { LEVEL_OPTIONS } from '../../shared/exercise-library';
import { isMobility, levelOf } from '../../shared/exercise-meta';
import { cardioActivity, isCardioExercise, type CatalogExercise } from '../../shared/workout-templates';
import { exerciseHomeFor, navigateBack } from '../back';
import { AgregarARutina } from '../components/AgregarARutina';
import { ExerciseImages } from '../components/ExerciseImages';
import { StrengthSection } from '../components/Strength';
import { HowToSteps } from '../components/HowToSteps';
import { IconAlert, IconBack } from '../components/Icons';
import { EQUIP_LABEL } from '../components/TrainingProfileForm';
import { isDiscouraged, loadLibrary } from '../picked-session';
import { queryDate, todayLocal } from '../today';
import { cachedTrainingProfile } from '../training-profile';

const equipment = (place: string | null) => (!place || place === 'casa' ? 'Sin equipo' : place === 'gimnasio' ? 'Gimnasio' : EQUIP_LABEL[place] ?? place);

export function FichaEjercicio({ id }: { id: string }) {
  const today = todayLocal();
  const date = queryDate() ?? today;
  const [ex, setEx] = useState<CatalogExercise | null | undefined>(undefined);
  const [warn, setWarn] = useState(false);
  const level = LEVEL_OPTIONS.find(([k]) => k === levelOf(id))?.[1];

  useEffect(() => {
    let active = true;
    loadLibrary(date).then((l) => {
      if (!active) return;
      const found = l.catalog.find((x) => x.id === id) ?? null;
      setEx(found);
      setWarn(found != null && isDiscouraged(found, l));
    }).catch(() => { if (active) setEx(null); });
    return () => { active = false; };
  }, [id, date]);

  const back = exerciseHomeFor(location.search);
  const acts = cachedTrainingProfile()?.activities ?? [];
  const tab = acts.includes('casa') && !acts.includes('gimnasio') ? 'casa' : 'gym';
  return (
    <main class="screen-enter">
      <header class="subbar">
        <button type="button" class="back-btn" onClick={() => navigateBack(back)} aria-label="Volver"><IconBack size={20} /></button>
        {/* El título de la página se toma del h1: aparece hasta saber el nombre. */}
        <div class="subbar-title">{ex !== undefined && <h1>{ex?.name ?? 'Ejercicio'}</h1>}</div>
      </header>
      {ex === null && <p>No encontramos ese ejercicio. <a class="link" href={back}>Ver ejercicios</a></p>}
      {ex === null && <StrengthSection id={id} />}
      {ex && (
        <>
          {warn && <p class="constraint-pill"><IconAlert size={14} /><span>Hoy no conviene por tus avisos de dolor o cansancio.</span></p>}
          <ExerciseImages id={ex.id} name={ex.name} images={ex.images} photosToggle />
          <dl class="week-stats">
            <dt>Músculos</dt><dd>{ex.muscle_groups.join(', ') || '—'}</dd>
            <dt>Equipo</dt><dd>{equipment(ex.place)}</dd>
            {level && <><dt>Nivel</dt><dd>{level}</dd></>}
          </dl>
          <StrengthSection id={ex.id} />
          <HowToSteps id={ex.id} name={ex.name} />
          <a class="btn primary full" href={`/entreno/nuevo?tab=${isCardioExercise(ex) ? `otro&act=${cardioActivity(ex.id)}` : tab}&ejercicio=${encodeURIComponent(ex.id)}${date !== today ? `&date=${date}` : ''}`}>Registrar este ejercicio</a>
          {!isCardioExercise(ex) && !isMobility(ex.id) && <AgregarARutina id={ex.id} />}
        </>
      )}
    </main>
  );
}
