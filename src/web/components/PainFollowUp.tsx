import { useEffect, useState } from 'preact/hooks';
import { addDays, formatShortDateEs } from '../../shared/dates';
import { carriedPain, followUpPain, painLabel, type PainAnswer } from '../../shared/pain';
import { localDb, save } from '../db/local';
import { DAY_CHANGED_EVENT } from './QuickLog';

const ANSWERS: [PainAnswer, string][] = [
  ['nada', 'Ya no duele'],
  ['mejor', 'Mejor'],
  ['igual', 'Igual'],
  ['peor', 'Peor'],
];
const pending = async (date: string) => carriedPain(await localDb.table('wellness').toArray(), date);

/** Pregunta de un toque por el dolor de un día anterior; mientras no se conteste, la sugerencia lo sigue cuidando. */
export function PainFollowUp({ date }: { date: string }) {
  const [pain, setPain] = useState<Awaited<ReturnType<typeof pending>>>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () =>
      void pending(date)
        .then((p) => alive && setPain(p))
        .catch(() => undefined);
    setPain(null);
    load();
    // Otra pantalla o la sincronización pudieron traer la respuesta.
    const onDay = (e: Event) => (e as CustomEvent<string>).detail === date && load();
    window.addEventListener(DAY_CHANGED_EVENT, onDay);
    return () => {
      alive = false;
      window.removeEventListener(DAY_CHANGED_EVENT, onDay);
    };
  }, [date]);

  if (!pain) return null;

  async function answer(a: PainAnswer) {
    if (saving || !pain) return;
    setSaving(true);
    setError(false);
    try {
      const prev = (await localDb.table('wellness').get(date)) as Record<string, unknown> | undefined;
      const kept = prev && !prev.deleted_at ? prev : undefined;
      await save('wellness', {
        ...(kept ?? {}),
        local_date: date,
        // La lista vacía también es una respuesta: sin ella, el dolor anterior seguiría contando.
        pain_regions: JSON.stringify(followUpPain(pain.regions, a)),
        source: typeof kept?.source === 'string' ? kept.source : 'manual',
        deleted_at: null,
      });
      setPain(null);
      window.dispatchEvent(new CustomEvent(DAY_CHANGED_EVENT, { detail: date }));
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  const when = pain.date === addDays(date, -1) ? 'Ayer' : `El ${formatShortDateEs(pain.date)}`;
  return (
    <section class="card" aria-label="Seguimiento del dolor">
      <h2>¿Cómo sigue el dolor?</h2>
      <p class="muted">
        {when} marcaste: {pain.regions.map((p) => painLabel(p.region).toLowerCase()).join(', ')}. Lo seguimos cuidando
        hasta que nos digas.
      </p>
      <div class="chips" role="group" aria-label="Cómo sigue el dolor">
        {ANSWERS.map(([id, label]) => (
          <button key={id} type="button" class="chip" disabled={saving} onClick={() => void answer(id)}>
            {label}
          </button>
        ))}
      </div>
      {error && (
        <p class="error" role="alert">
          No se pudo guardar. Intenta de nuevo.
        </p>
      )}
    </section>
  );
}
