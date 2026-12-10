import { useEffect, useState } from 'preact/hooks';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { todayLocal } from '../today';

type Goal = 'perder' | 'mantener' | 'recomposicion' | 'ganar' | 'rendimiento';
const GOALS: [Goal, string][] = [
  ['perder', 'Bajar grasa'], ['mantener', 'Mantener'], ['recomposicion', 'Recomposición'],
  ['ganar', 'Ganar músculo'], ['rendimiento', 'Rendir en el agua'],
];

export function Perfil() {
  const [p, setP] = useState({ sex: '', birth_date: '', height_cm: '', goal: 'mantener' as Goal, protein_g_per_kg: '1.8', pool_length_m: '25' });
  const [weight, setWeight] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    void localDb.table('profile').get('profile').then((row) => {
      if (row) setP((cur) => ({ ...cur, ...Object.fromEntries(Object.entries(row).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])) }) as typeof cur);
    });
  }, []);

  const set = (k: keyof typeof p) => (e: Event) => setP({ ...p, [k]: (e.target as HTMLInputElement).value });

  async function submit(e: Event) {
    e.preventDefault(); setError(''); setMsg('');
    const protein = Number(p.protein_g_per_kg);
    if (!(protein >= 1.6 && protein <= 2.2)) { setError('La proteína va de 1.6 a 2.2 g por kg.'); return; }
    await save('profile', {
      sex: p.sex || null, birth_date: p.birth_date || null, height_cm: p.height_cm ? Number(p.height_cm) : null,
      goal: p.goal, protein_g_per_kg: protein, pool_length_m: Number(p.pool_length_m),
    });
    if (weight) await save('body_metric', { id: newId(), local_date: todayLocal(), weight_kg: Number(weight), source: 'manual' });
    await syncNow().catch(() => undefined);
    setMsg('Perfil guardado.');
  }

  return (
    <main>
      <h1>Tu perfil</h1>
      <p class="muted">Con estos datos calculamos tus calorías y tu proteína de cada día.</p>
      <form onSubmit={submit}>
        <fieldset>
          <legend>Sexo</legend>
          <div class="choices">
            <label><input type="radio" name="sex" value="M" checked={p.sex === 'M'} onChange={set('sex')} />Hombre</label>
            <label><input type="radio" name="sex" value="F" checked={p.sex === 'F'} onChange={set('sex')} />Mujer</label>
          </div>
        </fieldset>
        <label for="birth">Fecha de nacimiento</label>
        <input id="birth" type="date" value={p.birth_date} onInput={set('birth_date')} />
        <label for="height">Estatura (cm)</label>
        <input id="height" type="number" inputMode="numeric" min="120" max="230" value={p.height_cm} onInput={set('height_cm')} />
        <label for="weight">Peso de hoy (kg)</label>
        <input id="weight" type="number" inputMode="decimal" step="0.1" min="30" max="250" value={weight}
          onInput={(e) => setWeight((e.target as HTMLInputElement).value)} />
        <label for="goal">Objetivo</label>
        <select id="goal" value={p.goal} onChange={set('goal')}>
          {GOALS.map(([v, l]) => <option value={v}>{l}</option>)}
        </select>
        <label for="protein">Proteína (g por kg)</label>
        <input id="protein" type="number" inputMode="decimal" step="0.1" value={p.protein_g_per_kg} onInput={set('protein_g_per_kg')} />
        <label for="pool">Largo de tu alberca (m)</label>
        <select id="pool" value={p.pool_length_m} onChange={set('pool_length_m')}>
          <option value="25">25 m</option><option value="50">50 m</option>
        </select>
        <p><button class="btn primary">Guardar perfil</button></p>
      </form>
      {error && <p class="error" role="alert">{error}</p>}
      {msg && <p role="status">{msg} <a href="/">Ver mi día</a></p>}
    </main>
  );
}
