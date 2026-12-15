import { useEffect, useState } from 'preact/hooks';
import { apiJson } from '../api';
import { todayLocal } from '../today';
import type { Finding, FindingCategory } from '../../shared/findings';
import { Mascot } from '../components/Mascot';
import { getMascotName } from '../mascot-name';
import { IconBack } from '../components/Icons';
import { navigateBack } from '../back';

type Res = { days_logged: number; findings: Finding[] };

const CATEGORY_LABEL: Record<FindingCategory, string> = {
  nutricion: 'Nutrición',
  sueno: 'Sueño',
  entreno: 'Entreno',
  micronutrientes: 'Micronutrientes',
  habitos: 'Hábitos',
};

export function Hallazgos() {
  const [res, setRes] = useState<Res | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    apiJson<Res>(`/api/progress/findings/${todayLocal()}`).then(setRes).catch(() => setError(true));
  }, []);

  return (
    <main class="screen-enter">
      <header class="subbar">
        <a class="back-btn" href="/progreso" aria-label="Volver" onClick={(e) => { e.preventDefault(); e.stopPropagation(); navigateBack('/progreso'); }}><IconBack size={20} /></a>
        <div class="subbar-title"><h1>Lo que vemos en tus datos</h1></div>
      </header>
      {!res && !error && <div class="sk-card" aria-busy="true" role="status"><span class="sr">Buscando patrones…</span></div>}
      {error && <section class="card empty-progress"><Mascot mood="rest" name={getMascotName()} /><p><strong>Sin conexión</strong></p><p class="muted">Abre esta pantalla con señal para ver tus patrones.</p></section>}
      {res && res.findings.length === 0 && (
        <section class="card empty-progress">
          <Mascot mood="swim" name={getMascotName()} />
          <p><strong>Todavía no hay patrones claros</strong></p>
          <p class="muted">Llevas {res.days_logged} {res.days_logged === 1 ? 'día registrado' : 'días registrados'} en los últimos 90. Con unas semanas de comidas, entrenos y sueño aparecen aquí.</p>
        </section>
      )}
      {res && res.findings.map((f) => (
        <section key={f.id} class="card" aria-label={f.title}>
          <div class="section-head">
            <h2>{f.title}</h2>
            {f.category && (
              <span class={f.category === 'micronutrientes' ? 'readiness-pill warn' : 'readiness-pill'}>
                {CATEGORY_LABEL[f.category]}
              </span>
            )}
          </div>
          <p>{f.detail}</p>
          <p class="muted">Basado en {f.samples} días.</p>
        </section>
      ))}
      {res && res.findings.length > 0 && <p class="muted field-hint">Son patrones de tus propios datos, no causas ni consejo médico.</p>}
    </main>
  );
}
