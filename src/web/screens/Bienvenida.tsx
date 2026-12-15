import { useEffect, useRef, useState } from 'preact/hooks';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { Mascot } from '../components/Mascot';
import { newId } from '../../shared/ids';
import { ageOn } from '../../shared/dates';
import { defaultTrainingProfile } from '../../shared/training-profile';
import { fetchTrainingProfile, saveTrainingProfile } from '../training-profile';
import { DEFAULT_MASCOT_NAME, getMascotName, setMascotName } from '../mascot-name';
import { todayLocal } from '../today';
import { cacheMovementProfile } from '../db/preferences';
import { isMovementProfile, type MovementProfile } from '../../shared/movement-profile';
import { useBackHandler } from '../back';

type Goal = 'perder' | 'mantener' | 'recomposicion' | 'ganar' | 'rendimiento';
const GOALS: [Goal, string, string][] = [
  ['perder', '🔥', 'Bajar grasa'], ['mantener', '⚖️', 'Mantener'], ['recomposicion', '🔄', 'Recomposición'],
  ['ganar', '💪', 'Ganar músculo'], ['rendimiento', '🏊', 'Rendir en el agua'],
];

const MOVEMENT_OPTIONS: [MovementProfile, string, string][] = [
  ['sedentario', '🚶', 'Me muevo poco (caminar, casa, oficina)'],
  ['gym', '🏋️', 'Voy al gimnasio o entreno en casa'],
  ['deporte', '🏊', 'Hago un deporte (nadar, correr, bici, fútbol…)'],
];

type Form = { movement: MovementProfile | ''; goal: Goal | ''; sex: 'M' | 'F' | ''; birth_date: string; height_cm: string; weight_kg: string; mascot: string };

/** Valida la pantalla 2: lo necesario para calcular las metas. */
export function bodyDataError(f: Pick<Form, 'sex' | 'birth_date' | 'height_cm' | 'weight_kg'>, today = todayLocal()): string {
  if (!f.sex) return 'Elige una opción.';
  const age = f.birth_date ? ageOn(f.birth_date, today) : NaN;
  if (!(age >= 14 && age <= 100)) return 'Revisa tu fecha de nacimiento.';
  const h = Number(f.height_cm), w = Number(f.weight_kg);
  if (!(h >= 120 && h <= 230)) return 'La estatura va de 120 a 230 cm.';
  if (!(w >= 30 && w <= 250)) return 'El peso va de 30 a 250 kg.';
  return '';
}

export function Bienvenida({ onDone, onWeek }: { onDone: () => void; onWeek: () => void }) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [f, setF] = useState<Form>({ movement: '', goal: '', sex: '', birth_date: '', height_cm: '', weight_kg: '', mascot: getMascotName() });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const touched = useRef(false);
  const localSaved = useRef(false);
  const upd = (patch: Partial<Form>) => { touched.current = true; setF((cur) => ({ ...cur, ...patch })); };

  useBackHandler(step > 1 && !busy, () => {
    setError('');
    setStep((cur) => (cur > 1 ? ((cur - 1) as 1 | 2 | 3) : cur));
  });

  useEffect(() => {
    void localDb.table('profile').get('profile').then((row: any) => {
      if (!row || touched.current) return;
      setF((cur) => ({
        ...cur,
        movement: isMovementProfile(row.movement_profile) ? row.movement_profile : cur.movement,
        goal: row.goal ?? cur.goal, sex: row.sex ?? cur.sex, birth_date: row.birth_date ?? cur.birth_date,
        height_cm: row.height_cm != null ? String(row.height_cm) : cur.height_cm,
      }));
    });
  }, []);

  function next() {
    if (step === 1) { if (!f.movement) { setError('Elige una opción.'); return; } setError(''); setStep(2); return; }
    if (step === 2) { if (!f.goal) { setError('Elige tu objetivo.'); return; } setError(''); setStep(3); return; }
    const msg = bodyDataError(f);
    if (msg) { setError(msg); return; }
    setError(''); setStep(4);
  }

  /** Guarda perfil, peso y nombre una sola vez; el perfil de entrenamiento queda en "saltado" con valores por defecto. */
  async function finish(destination: 'home' | 'week') {
    setBusy(true); setError('');
    try {
      if (!localSaved.current) {
        const prev: any = (await localDb.table('profile').get('profile')) ?? {};
        await save('profile', {
          ...prev,
          mascot_name: f.mascot.trim().slice(0, 20) || DEFAULT_MASCOT_NAME,
          sex: f.sex || null, birth_date: f.birth_date || null, height_cm: f.height_cm ? Number(f.height_cm) : null,
          movement_profile: f.movement || prev.movement_profile || null,
          goal: f.goal || 'mantener', protein_g_per_kg: prev.protein_g_per_kg ?? 1.8,
          pool_length_m: prev.pool_length_m ?? 25, plate_diameter_cm: prev.plate_diameter_cm ?? null,
        });
        if (f.weight_kg) await save('body_metric', { id: newId(), local_date: todayLocal(), weight_kg: Number(f.weight_kg), source: 'manual' });
        if (f.movement) cacheMovementProfile(f.movement);
        setMascotName(f.mascot);
        localSaved.current = true;
        await syncNow().catch(() => undefined);
      }
      const tp = await fetchTrainingProfile().catch(() => null);
      if (!tp || tp.onboarding_state === 'pending') {
        await saveTrainingProfile({ ...defaultTrainingProfile(), onboarding_state: 'skipped' });
      }
      if (destination === 'week') onWeek(); else onDone();
    } catch {
      setError('No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  const name = f.mascot.trim() || DEFAULT_MASCOT_NAME;
  return (
    <main class="screen-enter onboarding">
      <div class="quick-steps" role="progressbar" aria-label="Pasos" aria-valuemin={1} aria-valuemax={4} aria-valuenow={step}>
        {[1, 2, 3, 4].map((i) => <span key={i} class={i <= step ? 'on' : ''} />)}
      </div>

      {step === 1 && (
        <section class="onb-step">
          <Mascot mood="swim" size={96} name={name} />
          <h1>¿Cómo te mueves hoy?</h1>
          <div class="goal-grid" role="radiogroup" aria-label="Cómo te mueves">
            {MOVEMENT_OPTIONS.map(([v, emoji, label]) => (
              <button key={v} type="button" role="radio" aria-checked={f.movement === v} class={f.movement === v ? 'goal-card on' : 'goal-card'}
                onClick={() => upd({ movement: v })}>
                <span class="quick-emoji" aria-hidden="true">{emoji}</span><span>{label}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {step === 2 && (
        <section class="onb-step">
          <h1>¡Hola! ¿Cuál es tu objetivo?</h1>
          <div class="goal-grid" role="radiogroup" aria-label="Objetivo">
            {GOALS.map(([v, emoji, label]) => (
              <button key={v} type="button" role="radio" aria-checked={f.goal === v} class={f.goal === v ? 'goal-card on' : 'goal-card'}
                onClick={() => upd({ goal: v })}>
                <span class="quick-emoji" aria-hidden="true">{emoji}</span><span>{label}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {step === 3 && (
        <section class="onb-step">
          <h1>Cuéntanos de ti</h1>
          <p class="muted">Solo para calcular tus metas. Puedes cambiarlo en tu perfil.</p>
          <div class="quick-opts n2" role="radiogroup" aria-label="Sexo">
            {([['M', 'Hombre'], ['F', 'Mujer']] as const).map(([v, label]) => (
              <button key={v} type="button" role="radio" aria-checked={f.sex === v} class={f.sex === v ? 'quick-opt on' : 'quick-opt'} onClick={() => upd({ sex: v })}>{label}</button>
            ))}
          </div>
          <label for="ob-birth">Fecha de nacimiento</label>
          <input id="ob-birth" type="date" value={f.birth_date} onInput={(e) => upd({ birth_date: (e.target as HTMLInputElement).value })} />
          <div class="grid2">
            <div><label for="ob-h">Estatura (cm)</label>
              <input id="ob-h" type="number" inputMode="numeric" min="120" max="230" value={f.height_cm} onInput={(e) => upd({ height_cm: (e.target as HTMLInputElement).value })} /></div>
            <div><label for="ob-w">Peso (kg)</label>
              <input id="ob-w" type="number" inputMode="decimal" step="any" min="30" max="250" value={f.weight_kg} onInput={(e) => upd({ weight_kg: (e.target as HTMLInputElement).value })} /></div>
          </div>
        </section>
      )}

      {step === 4 && (
        <section class="onb-step">
          <Mascot mood="happy" size={110} name={name} />
          <h1>Ponle nombre a tu nutria</h1>
          <p class="muted">Te acompañará en tu día a día.</p>
          <label for="ob-name" class="sr">Nombre de tu nutria</label>
          <input id="ob-name" type="text" maxLength={20} value={f.mascot} placeholder={DEFAULT_MASCOT_NAME}
            onInput={(e) => upd({ mascot: (e.target as HTMLInputElement).value })} />
        </section>
      )}

      {error && <p class="error" role="alert">{error}</p>}
      <div class="item-row onb-actions">
        {step > 1 && <button type="button" class="btn" disabled={busy} onClick={() => { setError(''); setStep((step - 1) as 1 | 2 | 3); }}>Atrás</button>}
        {step < 4
          ? <button type="button" class="btn primary" onClick={next}>Siguiente</button>
          : <button type="button" class="btn primary" disabled={busy} onClick={() => void finish('home')}>Empezar</button>}
      </div>
      {step === 4 && <p><button type="button" class="link" disabled={busy} onClick={() => void finish('week')}>Armar mi semana de entrenos (opcional)</button></p>}
    </main>
  );
}
