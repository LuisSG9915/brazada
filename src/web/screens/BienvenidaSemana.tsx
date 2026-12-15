import { useEffect, useRef, useState } from 'preact/hooks';
import { TrainingProfileForm } from '../components/TrainingProfileForm';
import { defaultTrainingProfile, trainingProfileInput, type TrainingProfile } from '../../shared/training-profile';
import { fetchTrainingProfile, saveTrainingProfile } from '../training-profile';
import { useBackHandler } from '../back';

type Value = Omit<TrainingProfile, 'updated_at'>;

export function BienvenidaSemana({ onDone }: { onDone: () => void }) {
  const [value, setValue] = useState<Value>(defaultTrainingProfile);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const touched = useRef(false);
  const edit = (v: Value) => { touched.current = true; setValue(v); };

  useEffect(() => {
    let off = false;
    void fetchTrainingProfile().then((p) => {
      if (off || !p || touched.current) return;
      const { updated_at: _u, ...rest } = p;
      setValue(rest);
    });
    return () => { off = true; };
  }, []);

  const needsEquip = value.activities.some((a) => a === 'casa' || a === 'natacion' || a === 'gimnasio');
  const total = needsEquip ? 3 : 2;
  const shown = step === 3 && !needsEquip ? 2 : step;

  async function persist(state: 'done' | 'skipped') {
    let body: Value = { ...value, onboarding_state: state };
    if (!trainingProfileInput.safeParse(body).success) {
      if (state === 'done') { setError('Revisa tu semana: hay datos que no son válidos.'); return; }
      body = { ...defaultTrainingProfile(), onboarding_state: 'skipped' };
    }
    setBusy(true); setError('');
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
    <main class="screen-enter">
      <header class="subbar">
        <div class="subbar-title">
          <h1>Tu semana de entrenos</h1>
          <p class="subbar-sub">Paso {shown} de {total}. Así tus sugerencias salen a tu medida.</p>
        </div>
      </header>
      <section class="card">
        <TrainingProfileForm value={value} onChange={edit} step={step} />
        {error && <p class="error" role="alert">{error}</p>}
        <div class="item-row">
          {step > 1 && <button type="button" class="btn" disabled={busy} onClick={back}>Atrás</button>}
          {step < 3
            ? <button type="button" class="btn primary" onClick={next}>Siguiente</button>
            : <button type="button" class="btn primary" disabled={busy} onClick={() => void persist('done')}>Guardar</button>}
        </div>
        <p><button type="button" class="link" disabled={busy} onClick={() => void persist('skipped')}>Saltar por ahora</button></p>
      </section>
    </main>
  );
}
