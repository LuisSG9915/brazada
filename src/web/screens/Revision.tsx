import { useEffect, useState } from 'preact/hooks';
import { apiJson } from '../api';
import { localDb } from '../db/local';
import { todayLocal } from '../today';
import { weekReview, type WeekReview } from '../../shared/weekly-review';
import type { Progress } from '../../shared/progress';
import { formatShortDateEs } from '../../shared/dates';
import { Mascot } from '../components/Mascot';
import { getMascotName } from '../mascot-name';
import { IconBack } from '../components/Icons';

const CACHE_KEY = 'progress:last';

function Delta({ now, before, unit }: { now: number; before: number | undefined; unit: string }) {
  if (before == null || now === before) return null;
  const d = now - before;
  return <span class="muted"> ({d > 0 ? '+' : ''}{d} {unit} vs. semana anterior)</span>;
}

export function Revision() {
  const [r, setR] = useState<WeekReview | null>(null);
  const [offline, setOffline] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const p = await apiJson<Progress>(`/api/progress/${todayLocal()}`);
        await localDb.meta.put({ key: CACHE_KEY, value: p });
        if (!off) setR(weekReview(p));
      } catch {
        const cached = (await localDb.meta.get(CACHE_KEY))?.value as Progress | undefined;
        if (!off) { setR(cached ? weekReview(cached) : null); setOffline(true); }
      }
      if (!off) setLoaded(true);
    })();
    return () => { off = true; };
  }, []);

  const head = (
    <header class="subbar">
      <a class="back-btn" href="/progreso" aria-label="Volver"><IconBack size={20} /></a>
      <div class="subbar-title"><h1>Tu semana</h1></div>
    </header>
  );
  if (!loaded) return <main aria-busy="true"><span class="sr">Cargando tu semana…</span><div class="sk-card" /><div class="sk-card" /></main>;
  if (!r) {
    return (
      <main>{head}
        <section class="card empty-progress"><Mascot mood="rest" name={getMascotName()} /><p><strong>Sin conexión</strong></p>
          <p class="muted">Abre Progreso con señal una vez para guardar tus datos.</p></section>
      </main>
    );
  }
  const mood = r.loggedDays >= 5 ? 'happy' : r.loggedDays > 0 ? 'swim' : 'rest';
  return (
    <main class="screen-enter">
      {head}
      {offline && <p class="banner offline"><span>Sin conexión. Mostrando lo último guardado.</span></p>}
      <section class="card streak-card" aria-label="Resumen">
        <Mascot mood={mood} size={72} name={getMascotName()} />
        <div>
          <p class="muted">{formatShortDateEs(r.start)} – {formatShortDateEs(r.end)}</p>
          <ul class="week-highlights">{r.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
        </div>
      </section>
      <section class="card" aria-label="Números">
        <h2>Los números</h2>
        <dl class="week-stats">
          <dt>Días registrados</dt><dd><span class="num">{r.loggedDays}</span>/7<Delta now={r.loggedDays} before={r.prev?.loggedDays} unit="días" /></dd>
          {r.avgKcal != null && <><dt>Calorías por día</dt><dd><span class="num">{r.avgKcal}</span> kcal{r.targets && <span class="muted"> · meta {Math.round(r.targets.kcal)}</span>}</dd></>}
          {r.avgProtein != null && <><dt>Proteína por día</dt><dd><span class="num">{Math.round(r.avgProtein)}</span> g{r.targets && <span class="muted"> · meta {Math.round(r.targets.protein_g)}</span>}</dd></>}
          <dt>Entrenos</dt><dd><span class="num">{r.workouts}</span><Delta now={r.workouts} before={r.prev?.workouts} unit="" /></dd>
          {r.weightDeltaKg != null && <><dt>Peso</dt><dd><span class="num">{r.weightDeltaKg > 0 ? '+' : ''}{r.weightDeltaKg}</span> kg</dd></>}
        </dl>
      </section>
      <section class="card next-card" aria-label="Para la próxima semana">
        <p><strong>Para la próxima semana:</strong> {r.tip}</p>
      </section>
    </main>
  );
}
