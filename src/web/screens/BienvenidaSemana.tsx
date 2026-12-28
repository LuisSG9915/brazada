import { useEffect, useRef, useState } from 'preact/hooks';
import { useStepFocus } from '../use-step-focus';
import { TrainingProfileForm } from '../components/TrainingProfileForm';
import { defaultTrainingProfile, type TrainingProfile } from '../../shared/training-profile';
import { trainingProfileInput } from '../../shared/training-profile-schema';
import { fetchTrainingProfile, saveTrainingProfile } from '../training-profile';
import { useBackHandler } from '../back';
import { localDb } from '../db/local';
import { getMovementProfile } from '../db/preferences';
import type { ProfileData } from '../../shared/entities';
import { isMovementProfile, type MovementProfile } from '../../shared/movement-profile';

type Value = Omit<TrainingProfile, 'updated_at'>;

/** Semana inicial según cómo se mueve la persona; deporte no precarga nada. */
function preloadWeek(base: Value, mp: MovementProfile): Value {
  const days: Record<number, 'gimnasio' | 'caminata'> =
    mp === 'gym'
      ? { 0: 'gimnasio', 2: 'gimnasio', 4: 'gimnasio' }
      : mp === 'sedentario'
        ? { 0: 'caminata', 1: 'caminata', 2: 'caminata', 3: 'caminata', 4: 'caminata' }
        : {};
  const activity = mp === 'gym' ? 'gimnasio' : mp === 'sedentario' ? 'caminata' : null;
  if (!activity) return base;
  const minutes = mp === 'gym' ? 60 : 30;
  return {
    ...base,
    activities: [activity],
    week: base.week.map((d, i) => (days[i] ? { activity: days[i], minutes, coach: false } : d)),
  };
}

export function BienvenidaSemana({ onDone }: { onDone: () => void }) {
  const [value, setValue] = useState<Value>(defaultTrainingProfile);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const root = useStepFocus(step);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const touched = useRef(false);
  const edit = (v: Value) => {
    touched.current = true;
    setValue(v);
  };

  useEffect(() => {
    let off = false;
    void (async () => {
      const p = await fetchTrainingProfile().catch(() => null);
      const row: ProfileData | null | undefined = await localDb
        .table('profile')
        .get('profile')
        .catch(() => null);
      if (off) return;
      if (touched.current) {
        setReady(true);
        return;
      }
      const base: Value = p ? (({ updated_at: _u, ...rest }) => rest)(p) : defaultTrainingProfile();
      const isDefault = base.activities.length === 0 && base.week.every((d) => d.activity === 'descanso');
      const mp = isMovementProfile(row?.movement_profile) ? row.movement_profile : getMovementProfile();
      setValue(isDefault && mp ? preloadWeek(base, mp) : base);
      setReady(true);
    })();
    return () => {
      off = true;
    };
  }, []);

  const needsEquip = value.activities.some((a) => a === 'casa' || a === 'natacion' || a === 'gimnasio');
  const total = needsEquip ? 3 : 2;
  const shown = step === 3 && !needsEquip ? 2 : step;

  async function persist(state: 'done' | 'skipped') {
    let body: Value = { ...value, onboarding_state: state };
    if (!trainingProfileInput.safeParse(body).success) {
      if (state === 'done') {
        setError('Revisa tu semana: hay datos que no son válidos.');
        return;
      }
      body = { ...defaultTrainingProfile(), onboarding_state: 'skipped' };
    }
    setBusy(true);
    setError('');
    try {
      await saveTrainingProfile(body);
      onDone();
    } catch {
      setError('No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  const next = () => setStep(step === 1 && !needsEquip ? 3 : ((step + 1) as 2 | 3));
  const back = () => setStep(step === 3 && !needsEquip ? 1 : ((step - 1) as 1 | 2));

  useBackHandler(step > 1 && !busy, back);

  return (
    <main ref={root} class="screen-enter">
      <header class="subbar">
        <div class="subbar-title">
          <h1>Tu semana de entrenos</h1>
          <p class="subbar-sub">
            Paso {shown} de {total}. Así tus sugerencias salen a tu medida.
          </p>
        </div>
      </header>
      <section class="card" data-ready={ready ? '1' : undefined}>
        <TrainingProfileForm value={value} onChange={edit} step={step} />
        {error && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
        <div class="item-row">
          {step > 1 && (
            <button type="button" class="btn" disabled={busy} onClick={back}>
              Atrás
            </button>
          )}
          {step < 3 ? (
            <button type="button" class="btn primary" onClick={next}>
              Siguiente
            </button>
          ) : (
            <button type="button" class="btn primary" disabled={busy} onClick={() => void persist('done')}>
              Guardar
            </button>
          )}
        </div>
        <p>
          <button type="button" class="link" disabled={busy} onClick={() => void persist('skipped')}>
            Saltar por ahora
          </button>
        </p>
      </section>
    </main>
  );
}
