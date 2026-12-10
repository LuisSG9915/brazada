import { useState } from 'preact/hooks';
import { save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { todayLocal } from '../today';

const SCALES: [key: 'sleep_quality' | 'fatigue' | 'stress' | 'soreness', label: string][] = [
  ['sleep_quality', 'Calidad del sueño'], ['fatigue', 'Fatiga'], ['stress', 'Estrés'], ['soreness', 'Dolor muscular'],
];
const REGIONS: [string, string][] = [
  ['hombro_izq', 'Hombro izquierdo'], ['hombro_der', 'Hombro derecho'], ['cuello', 'Cuello'],
  ['espalda_baja', 'Espalda baja'], ['rodilla_izq', 'Rodilla izquierda'], ['rodilla_der', 'Rodilla derecha'], ['otro', 'Otro'],
];

export function CheckIn({ onDone = () => {} }: { onDone?: () => void }) {
  const [scores, setScores] = useState<Record<string, number | null>>({ sleep_quality: null, fatigue: null, stress: null, soreness: null });
  const [sleep, setSleep] = useState('');
  const [pain, setPain] = useState<Record<string, string>>({});
  const [weight, setWeight] = useState('');

  async function submit(e: Event) {
    e.preventDefault();
    const date = todayLocal();
    const regions = REGIONS.map(([r]) => ({ region: r, level: Number(pain[r] || 0) })).filter((p) => p.level > 0);
    await save('wellness', {
      local_date: date, ...scores, sleep_h: sleep ? Number(sleep) : null,
      pain_regions: regions.length ? JSON.stringify(regions) : null, source: 'manual',
    });
    if (weight) await save('body_metric', { id: newId(), local_date: date, weight_kg: Number(weight), source: 'manual' });
    await syncNow().catch(() => undefined);
    onDone();
  }

  return (
    <main>
      <h1>Check-in</h1>
      <p class="muted">1 es muy bien, 7 es muy mal.</p>
      <form onSubmit={submit}>
        {SCALES.map(([key, label]) => (
          <fieldset>
            <legend>{label}</legend>
            <div class="scale">
              {[1, 2, 3, 4, 5, 6, 7].map((v) => (
                <label class={scores[key] === v ? 'on' : ''}>
                  <input type="radio" name={key} value={v} aria-label={`${label}: ${v}`} checked={scores[key] === v}
                    onChange={() => setScores({ ...scores, [key]: v })} />
                  <span class="num">{v}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <label for="sleep">Horas de sueño</label>
        <input id="sleep" type="number" inputMode="decimal" step="0.25" min="0" max="16" value={sleep} onInput={(e) => setSleep((e.target as HTMLInputElement).value)} />
        <h2>Dolor (0 a 10)</h2>
        <div class="grid2">
          {REGIONS.map(([r, label]) => (
            <div><label for={`p-${r}`}>{label}</label>
              <input id={`p-${r}`} type="number" inputMode="numeric" min="0" max="10" value={pain[r] ?? ''} placeholder="0"
                onInput={(e) => setPain({ ...pain, [r]: (e.target as HTMLInputElement).value })} /></div>
          ))}
        </div>
        <label for="w">Peso (kg, opcional)</label>
        <input id="w" type="number" inputMode="decimal" step="0.1" value={weight} onInput={(e) => setWeight((e.target as HTMLInputElement).value)} />
        <p><button class="btn primary">Guardar check-in</button></p>
      </form>
    </main>
  );
}
