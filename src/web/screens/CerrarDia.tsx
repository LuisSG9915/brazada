import { useEffect, useState } from 'preact/hooks';
import { apiJson } from '../api';
import { save } from '../db/local';
import { syncNow } from '../db/sync';
import { slotForTime, SLOT_LABEL } from '../slots';
import { getUserTz, queryDate, todayLocal } from '../today';
import { isoForLocalDate } from '../../shared/dates';
import { newId } from '../../shared/ids';
import type { Nutrients } from '../../shared/nutrition';
import { Mascot } from '../components/Mascot';
import { getMascotName } from '../mascot-name';
import { IconBack } from '../components/Icons';

type Item = { food_id: string; name_es: string; grams: number; nutrients: Nutrients };
type Option = { name: string; why: string; items: Item[]; totals: Nutrients };
type Res = { date: string; remaining: { kcal: number; protein_g: number; carbs_g: number }; options: Option[]; reason?: string; ai_run_id?: string };

const hhmm = (d = new Date()) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

export function CerrarDia({ onDone = () => {} }: { onDone?: () => void }) {
  const date = queryDate() ?? todayLocal();
  const [res, setRes] = useState<Res | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState<number | null>(null);

  useEffect(() => {
    let off = false;
    apiJson<Res>('/api/suggestions/close-day', { method: 'POST', body: JSON.stringify({ date, time_local: hhmm() }) })
      .then((r) => { if (!off) setRes(r); })
      .catch((err) => {
        if (off) return;
        const status = (err as { status?: number }).status;
        setError(status === 429 ? 'Llegaste al límite de sugerencias de IA de hoy. Registra tu comida con Frecuentes o Buscar.'
          : status === 409 ? 'Completa tu perfil y registra algunas comidas para que pueda sugerirte.'
          : 'Esta sugerencia necesita conexión. Intenta de nuevo con señal.');
      });
    return () => { off = true; };
  }, [date]);

  async function register(o: Option, idx: number) {
    setSaving(idx);
    const now = new Date();
    const mealId = newId();
    await save('meal', {
      id: mealId, local_date: date, slot: slotForTime(now.getHours(), now.getMinutes()), input_mode: 'manual',
      eaten_at: date === todayLocal() ? now.toISOString() : isoForLocalDate(date, getUserTz()),
      raw_input: `Cerrar el día: ${o.name}`,
      ...(res?.ai_run_id ? { ai_run_id: res.ai_run_id } : {}),
    });
    for (const i of o.items) await save('meal_item', { id: newId(), meal_id: mealId, food_id: i.food_id, recipe_id: null, grams: i.grams, ...i.nutrients });
    await syncNow().catch(() => undefined);
    onDone();
  }

  const backHref = queryDate() ? `/?date=${queryDate()}` : '/';
  return (
    <main class="screen-enter">
      <header class="subbar">
        <a class="back-btn" href={backHref} aria-label="Volver"><IconBack size={20} /></a>
        <div class="subbar-title"><h1>Cierra tu día</h1></div>
      </header>
      {!res && !error && (
        <section class="card empty-progress" aria-busy="true" role="status">
          <Mascot mood="swim" name={getMascotName()} />
          <p><strong>Buscando opciones con lo que sueles comer…</strong></p>
        </section>
      )}
      {error && <section class="card empty-progress"><Mascot mood="rest" name={getMascotName()} /><p class="error" role="alert">{error}</p><a class="btn" href={`/comida/nueva${queryDate() ? `?date=${queryDate()}` : ''}`}>Registrar comida</a></section>}
      {res && res.options.length === 0 && (
        <section class="card empty-progress">
          <Mascot mood={res.reason === 'nada_que_cerrar' ? 'happy' : 'rest'} name={getMascotName()} />
          <p><strong>{res.reason === 'nada_que_cerrar' ? '¡Tu día ya está cerrado!' : 'No encontré una opción que cierre bien tu día.'}</strong></p>
          {res.reason !== 'nada_que_cerrar' && <a class="btn" href={`/comida/nueva${queryDate() ? `?date=${queryDate()}` : ''}`}>Registrar comida</a>}
        </section>
      )}
      {res && res.options.length > 0 && (
        <>
          <p class="muted">Te faltan <span class="num">{Math.round(res.remaining.protein_g)}</span> g de proteína y <span class="num">{Math.round(res.remaining.kcal)}</span> kcal.</p>
          {res.options.map((o, idx) => (
            <section key={idx} class="card close-option" aria-label={o.name}>
              <h2>{o.name}</h2>
              <p class="muted">{o.why}</p>
              <ul class="close-items">
                {o.items.map((i) => <li key={i.food_id}><span class="num">{i.grams} g</span> {i.name_es}</li>)}
              </ul>
              <p class="close-totals"><span class="count-pill"><span class="num">+{Math.round(o.totals.protein_g)}</span> g proteína</span>{' '}
                <span class="count-pill"><span class="num">{Math.round(o.totals.kcal)}</span> kcal</span></p>
              <button type="button" class="btn primary full" disabled={saving !== null} onClick={() => void register(o, idx)}>
                {saving === idx ? 'Guardando…' : `Registrar como ${SLOT_LABEL[slotForTime(new Date().getHours(), new Date().getMinutes())].toLowerCase()}`}
              </button>
            </section>
          ))}
        </>
      )}
    </main>
  );
}
