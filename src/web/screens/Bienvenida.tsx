import { cacheGentleMode } from '../gentle-mode';
import type { UnitSystem } from '../../shared/units';
import { getUnits } from '../units';
import { HeightField, WeightField } from '../components/UnitFields';
import { useEffect, useRef, useState } from 'preact/hooks';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { withTimeout } from '../db/sync-wait';
import { Mascot } from '../components/Mascot';
import { newId } from '../../shared/ids';
import { CONSENT_VERSION } from '../../shared/consent';
import { ageOn } from '../../shared/dates';
import { defaultTrainingProfile } from '../../shared/training-profile';
import { fetchTrainingProfile, saveTrainingProfile } from '../training-profile';
import { DEFAULT_MASCOT_NAME, getMascotName, setMascotName } from '../mascot-name';
import { todayLocal } from '../today';
import { cacheMovementProfile } from '../db/preferences';
import { isMovementProfile, type MovementProfile } from '../../shared/movement-profile';
import { useBackHandler } from '../back';
import {
  ED_SCREEN_QUESTIONS, ED_SUPPORT_MESSAGE, PREGNANCY_SUPPORT_MESSAGE, ageFromBirthDate, edScreenPositive,
  goalBlockedReason, bmiOf, LOW_WEIGHT_MESSAGE, NO_AGE_MESSAGE, type SafetyContext,
} from '../../shared/safety';
import {
  ALLERGY_OPTIONS, CONDITION_OPTIONS, MEDICATION_MAX, hasPregnancyOrLactation, serializeAllergies, serializeConditions,
} from '../../shared/clinical';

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

type Form = {
  movement: MovementProfile | ''; goal: Goal | ''; sex: 'M' | 'F' | ''; birth_date: string; height_cm: string; weight_kg: string; mascot: string;
  allergies: string[]; conditions: string[]; medications: string;
};
const TOTAL_STEPS = 7;

/** Valida la pantalla de datos del cuerpo: lo necesario para calcular las metas. */
export function bodyDataError(f: Pick<Form, 'sex' | 'birth_date' | 'height_cm' | 'weight_kg'>, today = todayLocal(), units: UnitSystem = 'metric'): string {
  if (!f.sex) return 'Elige una opción.';
  const age = f.birth_date ? ageOn(f.birth_date, today) : NaN;
  if (age >= 0 && age < 18) return 'Tali Fitness es para mayores de 18 años. Revisa tu fecha de nacimiento.';
  if (!(age >= 18 && age <= 100)) return 'Revisa tu fecha de nacimiento.';
  const h = Number(f.height_cm), w = Number(f.weight_kg);
  if (!(h >= 120 && h <= 230)) return units === 'imperial' ? 'La estatura va de 3 pies 11 pulgadas a 7 pies 7 pulgadas.' : 'La estatura va de 120 a 230 cm.';
  if (!(w >= 30 && w <= 250)) return units === 'imperial' ? 'El peso va de 66 a 551 lb.' : 'El peso va de 30 a 250 kg.';
  return '';
}

/** Pantalla de cribado: todas las preguntas deben responderse. */
export function screeningComplete(answers: readonly (boolean | null)[]): boolean {
  return answers.length === ED_SCREEN_QUESTIONS.length && answers.every((a) => a === true || a === false);
}

export function Bienvenida({ onDone, onWeek }: { onDone: () => void; onWeek: () => void }) {
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5 | 6 | 7>(1);
  const [f, setF] = useState<Form>({
    movement: '', goal: '', sex: '', birth_date: '', height_cm: '', weight_kg: '', mascot: getMascotName(),
    allergies: [], conditions: [], medications: '',
  });
  const [screening, setScreening] = useState<(boolean | null)[]>(() => ED_SCREEN_QUESTIONS.map(() => null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const touched = useRef(false);
  const localSaved = useRef(false);
  const upd = (patch: Partial<Form>) => { touched.current = true; setF((cur) => ({ ...cur, ...patch })); };

  useBackHandler(step > 1 && !busy, () => {
    setError('');
    setStep((cur) => (cur > 1 ? ((cur - 1) as 1 | 2 | 3 | 4 | 5 | 6) : cur));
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

  const [consent, setConsent] = useState(false);
  const age = ageFromBirthDate(f.birth_date, todayLocal());
  const positive = edScreenPositive(screening);
  const pregnantOrLactating = hasPregnancyOrLactation(f.conditions);
  const bmi = bmiOf(Number(f.weight_kg) || null, Number(f.height_cm) || null);
  const safetyCtx: SafetyContext = { age, edScreenPositive: positive, pregnantOrLactating, bmi };
  const allowedGoals = GOALS.filter(([v]) => !goalBlockedReason(v, safetyCtx));

  function next() {
    if (step === 1) {
      if (!consent) { setError('Para continuar, acepta el tratamiento de tus datos de salud.'); return; }
      setError(''); setStep(2); return;
    }
    if (step === 2) { if (!f.movement) { setError('Elige una opción.'); return; } setError(''); setStep(3); return; }
    if (step === 3) {
      const msg = bodyDataError(f, undefined, getUnits());
      if (msg) { setError(msg); return; }
      setError(''); setStep(4); return;
    }
    if (step === 4) { setError(''); setStep(5); return; }
    if (step === 5) {
      if (!screeningComplete(screening)) { setError('Responde las 5 preguntas para continuar.'); return; }
      const ctx: SafetyContext = { age, edScreenPositive: edScreenPositive(screening), pregnantOrLactating, bmi };
      if (f.goal && goalBlockedReason(f.goal, ctx)) upd({ goal: '' });
      setError(''); setStep(6); return;
    }
    if (step === 6) {
      if (!f.goal) { setError('Elige tu objetivo.'); return; }
      if (goalBlockedReason(f.goal, safetyCtx)) { setError('Por tu seguridad, ese objetivo no está disponible.'); return; }
      setError(''); setStep(7);
    }
  }

  /** Guarda perfil, peso y nombre una sola vez; el perfil de entrenamiento queda en "saltado" con valores por defecto. */
  async function finish(destination: 'home' | 'week') {
    setBusy(true); setError('');
    try {
      if (!localSaved.current) {
        const prev: any = (await localDb.table('profile').get('profile')) ?? {};
        const now = new Date().toISOString();
        cacheGentleMode(edScreenPositive(screening));
        await save('profile', {
          ...prev,
          mascot_name: f.mascot.trim().slice(0, 20) || DEFAULT_MASCOT_NAME,
          sex: f.sex || null, birth_date: f.birth_date || null, height_cm: f.height_cm ? Number(f.height_cm) : null,
          movement_profile: f.movement || prev.movement_profile || null,
          goal: f.goal || 'mantener', protein_g_per_kg: prev.protein_g_per_kg ?? 1.8,
          pool_length_m: prev.pool_length_m ?? 25, plate_diameter_cm: prev.plate_diameter_cm ?? null,
          ed_screen_positive: positive ? 1 : 0,
          ed_screen_at: now,
          health_disclaimer_at: now,
          health_consent_at: now, health_consent_version: CONSENT_VERSION,
          allergies: serializeAllergies(f.allergies),
          conditions: serializeConditions(f.conditions),
          medications: f.medications.trim().slice(0, MEDICATION_MAX) || null,
        });
        if (f.weight_kg) await save('body_metric', { id: newId(), local_date: todayLocal(), weight_kg: Number(f.weight_kg), source: 'manual' });
        if (f.movement) cacheMovementProfile(f.movement);
        setMascotName(f.mascot);
        localSaved.current = true;
        void syncNow().catch(() => undefined);
      }
      const tp = await withTimeout(fetchTrainingProfile(), 12_000).catch(() => null);
      if (!tp || tp.onboarding_state === 'pending') {
        await withTimeout(saveTrainingProfile({ ...defaultTrainingProfile(), onboarding_state: 'skipped' }), 12_000);
      }
      if (destination === 'week') onWeek(); else onDone();
    } catch {
      setError('No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  const name = f.mascot.trim() || DEFAULT_MASCOT_NAME;
  const blockReason = goalBlockedReason('perder', safetyCtx);
  const nextLabel = step === 1 ? 'Entendido, continuar' : 'Siguiente';
  return (
    <main class="screen-enter onboarding">
      <div class="quick-steps" role="progressbar" aria-label="Pasos" aria-valuemin={1} aria-valuemax={TOTAL_STEPS} aria-valuenow={step}>
        {Array.from({ length: TOTAL_STEPS }, (_, i) => <span key={i} class={i + 1 <= step ? 'on' : ''} />)}
      </div>
      <p class="muted onb-step-count">Paso {step} de {TOTAL_STEPS}</p>

      {step === 1 && (
        <section class="onb-step">
          <Mascot mood="swim" size={96} name={name} />
          <h1>Antes de empezar</h1>
          <div class="card" style="text-align:left">
            <p>Tali Fitness te ayuda a llevar tu comida, entrenamiento, sueño y bienestar. <strong>No es un dispositivo médico ni sustituye la atención de un profesional de la salud.</strong></p>
            <p>Las metas son estimaciones con fórmulas generales y no consideran embarazo, lactancia, medicamentos, enfermedades ni alergias.</p>
            <p>Si tienes dolor en el pecho, te falta el aire o te desmayas, busca atención médica de inmediato (en México, <strong>911</strong>).</p>
            <p><a href="/salud" target="_blank" rel="noopener">Leer el aviso de salud completo</a></p>
          </div>
          <label class="check-row" for="ob-consent" style="text-align:left;display:flex;gap:10px;align-items:flex-start">
            <input id="ob-consent" type="checkbox" checked={consent} onChange={(e) => { setConsent((e.target as HTMLInputElement).checked); setError(''); }} />
            <span>Acepto que Tali Fitness trate mis datos de salud (comidas, peso, sueño, ánimo, ciclo y los que conecte desde Health Connect) para darme metas y sugerencias, según la <a href="/privacidad" target="_blank" rel="noopener">política de privacidad</a>. Puedo borrar mi cuenta y mis datos cuando quiera.</span>
          </label>
          <p class="muted">Al continuar confirmas que leíste este aviso.</p>
        </section>
      )}

      {step === 2 && (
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
            <div><HeightField id="ob-h" value={f.height_cm} onValue={(v) => upd({ height_cm: v })} /></div>
            <div><WeightField id="ob-w" value={f.weight_kg} onValue={(v) => upd({ weight_kg: v })} /></div>
          </div>
        </section>
      )}

      {step === 4 && (
        <section class="onb-step">
          <h1>¿Algo que debamos cuidar?</h1>
          <p class="muted">Opcional. Solo lo usamos para avisos de seguridad; no sustituye la atención médica. Puedes cambiarlo en tu perfil.</p>
          <div class="card" style="text-align:left;width:100%">
            <h2>Alergias alimentarias</h2>
            <div class="quick-opts n3" role="group" aria-label="Alergias alimentarias">
              {ALLERGY_OPTIONS.map((o) => {
                const on = f.allergies.includes(o.id);
                return (
                  <button key={o.id} type="button" aria-pressed={on} class={on ? 'quick-opt on' : 'quick-opt'}
                    onClick={() => upd({ allergies: on ? f.allergies.filter((x) => x !== o.id) : [...f.allergies, o.id] })}>{o.label}</button>
                );
              })}
            </div>
            <p class="muted">Si no tienes, déjalo vacío.</p>
          </div>
          <div class="card" style="text-align:left;width:100%">
            <h2>Condiciones</h2>
            <div class="quick-opts n3" role="group" aria-label="Condiciones de salud">
              {CONDITION_OPTIONS.map((o) => {
                const on = f.conditions.includes(o.id);
                return (
                  <button key={o.id} type="button" aria-pressed={on} class={on ? 'quick-opt on' : 'quick-opt'}
                    onClick={() => upd({ conditions: on ? f.conditions.filter((x) => x !== o.id) : [...f.conditions, o.id] })}>{o.label}</button>
                );
              })}
            </div>
            <p class="muted">Embarazo y lactancia desactivan las metas para bajar de peso.</p>
          </div>
          <div style="text-align:left;width:100%">
            <label for="ob-meds">Medicamentos que tomes (opcional)</label>
            <input id="ob-meds" type="text" maxLength={MEDICATION_MAX} value={f.medications}
              placeholder="Ninguno" onInput={(e) => upd({ medications: (e.target as HTMLInputElement).value })} />
            <p class="muted">Solo para tu contexto. La app no revisa interacciones.</p>
          </div>
        </section>
      )}

      {step === 5 && (
        <section class="onb-step">
          <h1>Cómo te sientes con la comida</h1>
          <p class="muted">Estas preguntas nos ayudan a cuidarte. No se guardan tus respuestas, solo si el resultado fue positivo.</p>
          {ED_SCREEN_QUESTIONS.map((q, i) => (
            <div key={i} class="card" style="text-align:left;width:100%">
              <p id={`ed-q-${i}`}>{q}</p>
              <div class="quick-opts n2" role="radiogroup" aria-labelledby={`ed-q-${i}`}>
                <button type="button" role="radio" aria-checked={screening[i] === true} class={screening[i] === true ? 'quick-opt on' : 'quick-opt'}
                  onClick={() => { setError(''); setScreening((cur) => cur.map((v, j) => (j === i ? true : v))); }}>Sí</button>
                <button type="button" role="radio" aria-checked={screening[i] === false} class={screening[i] === false ? 'quick-opt on' : 'quick-opt'}
                  onClick={() => { setError(''); setScreening((cur) => cur.map((v, j) => (j === i ? false : v))); }}>No</button>
              </div>
            </div>
          ))}
          {positive && screeningComplete(screening) && (
            <p class="card" role="status" style="text-align:left">{ED_SUPPORT_MESSAGE}</p>
          )}
        </section>
      )}

      {step === 6 && (
        <section class="onb-step">
          <h1>¿Cuál es tu objetivo?</h1>
          {blockReason === 'menor' && (
            <p class="muted" role="note">Tienes menos de 18 años: por tu seguridad no calculamos metas para bajar de peso. Elige mantener o rendir.</p>
          )}
          {blockReason === 'embarazo' && (
            <p class="muted" role="note">{PREGNANCY_SUPPORT_MESSAGE}</p>
          )}
          {blockReason === 'sin_edad' && (
            <p class="muted" role="note">{NO_AGE_MESSAGE}</p>
          )}
          {blockReason === 'bajo_peso' && (
            <p class="muted" role="note">{LOW_WEIGHT_MESSAGE}</p>
          )}
          {blockReason === 'cribado' && (
            <p class="muted" role="note">{ED_SUPPORT_MESSAGE}</p>
          )}
          <div class="goal-grid" role="radiogroup" aria-label="Objetivo">
            {allowedGoals.map(([v, emoji, label]) => (
              <button key={v} type="button" role="radio" aria-checked={f.goal === v} class={f.goal === v ? 'goal-card on' : 'goal-card'}
                onClick={() => upd({ goal: v })}>
                <span class="quick-emoji" aria-hidden="true">{emoji}</span><span>{label}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {step === 7 && (
        <section class="onb-step">
          <Mascot mood="happy" size={110} name={name} />
          <h1>Ponle nombre a tu Tali</h1>
          <p class="muted">Te acompañará en tu día a día.</p>
          <p class="muted">Tu primer paso al empezar: registra una comida con una foto. Toma menos de 10 segundos y ya verás tus metas de proteína y agua en Hoy.</p>
          <label for="ob-name" class="sr">Nombre de tu Tali</label>
          <input id="ob-name" type="text" maxLength={20} value={f.mascot} placeholder={DEFAULT_MASCOT_NAME}
            onInput={(e) => upd({ mascot: (e.target as HTMLInputElement).value })} />
        </section>
      )}

      {error && <p class="error" role="alert">{error}</p>}
      <div class="item-row onb-actions">
        {step > 1 && <button type="button" class="btn" disabled={busy} onClick={() => { setError(''); setStep((step - 1) as 1 | 2 | 3 | 4 | 5 | 6); }}>Atrás</button>}
        {step < TOTAL_STEPS
          ? <button type="button" class="btn primary" onClick={next}>{nextLabel}</button>
          : <button type="button" class="btn primary" disabled={busy} onClick={() => void finish('home')}>Empezar</button>}
      </div>
      {step === TOTAL_STEPS && <p><button type="button" class="link" disabled={busy} onClick={() => void finish('week')}>Armar mi semana de entrenos (opcional)</button></p>}
    </main>
  );
}
