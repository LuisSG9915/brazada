import { useState } from 'preact/hooks';
import { save } from '../db/local';
import { syncNow } from '../db/sync';
import { queryDate, todayLocal } from '../today';
import { getMascotName } from '../mascot-name';
import { Mascot } from './Mascot';
import { IconBack } from './Icons';

type Option = { value: number; emoji: string; label: string };
type Question = { key: 'sleep' | 'energy' | 'pain'; title: string; options: Option[] };

/**
 * Valores en la escala Hooper (1 = muy bien, 7 = muy mal), para que `hooper` y la
 * preparación del día sigan funcionando sin las 4 preguntas largas.
 */
const QUESTIONS: Question[] = [
  { key: 'sleep', title: '¿Cómo dormiste?', options: [
    { value: 6, emoji: '😴', label: 'Mal' }, { value: 4, emoji: '🙂', label: 'Regular' }, { value: 2, emoji: '😄', label: 'Bien' }] },
  { key: 'energy', title: '¿Y tu energía?', options: [
    { value: 6, emoji: '🪫', label: 'Baja' }, { value: 4, emoji: '🙂', label: 'Normal' }, { value: 2, emoji: '⚡', label: 'Alta' }] },
  { key: 'pain', title: '¿Algún dolor o molestia?', options: [
    { value: 2, emoji: '👍', label: 'No' }, { value: 5, emoji: '🤕', label: 'Sí' }] },
];
/** El estrés no se pregunta en el modo rápido: se guarda en el punto medio de la escala. */
const NEUTRAL_STRESS = 4;

export function CheckInRapido({ onDone, onMore }: { onDone: () => void; onMore: () => void }) {
  const [answers, setAnswers] = useState<Partial<Record<Question['key'], number>>>({});
  const [saving, setSaving] = useState(false);
  const answered = Object.keys(answers).length;
  const d = queryDate();

  async function pick(key: Question['key'], value: number) {
    if (saving) return;
    const next = { ...answers, [key]: value };
    setAnswers(next);
    if (next.sleep == null || next.energy == null || next.pain == null) return;
    setSaving(true);
    await save('wellness', {
      local_date: d ?? todayLocal(),
      sleep_quality: next.sleep, fatigue: next.energy, stress: NEUTRAL_STRESS, soreness: next.pain,
      sleep_h: null, bed_time: null, wake_time: null, resting_hr: null, hrv_ms: null, pain_regions: null, source: 'manual',
    });
    await syncNow().catch(() => undefined);
    onDone();
  }

  return (
    <main class="screen-enter checkin-quick">
      <header class="subbar">
        <a class="back-btn" href={d ? `/?date=${d}` : '/'} aria-label="Volver"><IconBack size={20} /></a>
        <div class="subbar-title"><h1>Check-in</h1></div>
      </header>
      <div class="hero-top">
        <Mascot mood={answered === 3 ? 'happy' : 'swim'} name={getMascotName()} />
        <p class="mascot-bubble">{answered === 3 ? '¡Listo! Guardando…' : 'Tres toques y listo.'}</p>
      </div>
      <div class="quick-steps" role="progressbar" aria-label="Preguntas respondidas" aria-valuemin={0} aria-valuemax={3} aria-valuenow={answered}>
        {[0, 1, 2].map((i) => <span key={i} class={i < answered ? 'on' : ''} />)}
      </div>
      {QUESTIONS.map((q) => (
        <fieldset key={q.key} class="card quick-q" disabled={saving}>
          <legend>{q.title}</legend>
          <div class={`quick-opts n${q.options.length}`}>
            {q.options.map((o) => (
              <button key={o.value} type="button" class={answers[q.key] === o.value ? 'quick-opt on' : 'quick-opt'}
                aria-pressed={answers[q.key] === o.value} aria-label={`${q.title} ${o.label}`} onClick={() => void pick(q.key, o.value)}>
                <span class="quick-emoji" aria-hidden="true">{o.emoji}</span>
                <span>{o.label}</span>
              </button>
            ))}
          </div>
        </fieldset>
      ))}
      <button type="button" class="link quick-more" onClick={onMore}>Más detalle: horas, captura del reloj, zonas de dolor y peso</button>
    </main>
  );
}
