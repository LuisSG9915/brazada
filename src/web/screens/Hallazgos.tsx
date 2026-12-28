import { useEffect, useState } from 'preact/hooks';
import { apiJson } from '../api';
import { todayLocal } from '../today';
import { forGentleMode, type Finding, type FindingCategory } from '../../shared/findings';
import { isGentleMode } from '../gentle-mode';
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

/** Días con registro a partir de los cuales suelen aparecer patrones. */
const FINDINGS_MIN_DAYS = 14;

export function Hallazgos() {
  const [res, setRes] = useState<Res | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setError(false);
    apiJson<Res>(`/api/progress/findings/${todayLocal()}`)
      .then((r) => setRes(isGentleMode() ? { ...r, findings: forGentleMode(r.findings) } : r))
      .catch(() => setError(true));
  }, [attempt]);
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;

  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          class="back-btn"
          href="/progreso"
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            navigateBack('/progreso');
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Lo que vemos en tus datos</h1>
        </div>
      </header>
      {!res && !error && (
        <div class="sk-card" aria-busy="true" role="status">
          <span class="sr">Buscando patrones…</span>
        </div>
      )}
      {error && (
        <section class="card empty-progress">
          <Mascot mood="rest" name={getMascotName()} />
          <p>
            <strong>{offline ? 'Sin conexión' : 'No pudimos cargar tus patrones'}</strong>
          </p>
          <p class="muted">
            {offline
              ? 'Abre esta pantalla con señal para ver tus patrones.'
              : 'Algo falló de nuestro lado. Inténtalo de nuevo en un momento.'}
          </p>
          <button type="button" class="btn" onClick={() => setAttempt((n) => n + 1)}>
            Reintentar
          </button>
        </section>
      )}
      {res && res.findings.length === 0 && (
        <section class="card empty-progress">
          <Mascot mood="swim" name={getMascotName()} />
          <p>
            <strong>Todavía no hay patrones claros</strong>
          </p>
          <p class="muted">
            Llevas {res.days_logged} {res.days_logged === 1 ? 'día registrado' : 'días registrados'} en los últimos 90.
            Con unas semanas de comidas, entrenos y sueño aparecen aquí.
          </p>
          <progress
            max={FINDINGS_MIN_DAYS}
            value={Math.min(res.days_logged, FINDINGS_MIN_DAYS)}
            aria-label="Días registrados para ver patrones"
          />
          <p class="muted">
            {res.days_logged >= FINDINGS_MIN_DAYS
              ? 'Si hoy no ves patrones es que tus días se parecen mucho. Para comparar calorías solo usamos los días que marcas como completos al cerrar el día.'
              : `Faltan unos ${FINDINGS_MIN_DAYS - res.days_logged} días con registro.`}
          </p>
          <a class="btn primary" href="/comida/nueva">
            Registrar una comida
          </a>
        </section>
      )}
      {res &&
        res.findings.map((f) => (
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
      {res && res.findings.length > 0 && (
        <p class="muted field-hint">Son patrones de tus propios datos, no causas ni consejo médico.</p>
      )}
    </main>
  );
}
