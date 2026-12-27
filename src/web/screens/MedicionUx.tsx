import { useEffect, useState } from 'preact/hooks';
import { apiJson } from '../api';
import { navigateBack } from '../back';
import { IconBack } from '../components/Icons';
import { formatShortDateEs } from '../../shared/dates';
import { UX_MIN, type UxEvent, type UxReport } from '../../shared/ux-events';

const TITLE: Record<UxEvent, string> = {
  bienvenida: 'Bienvenida: pasos terminados',
  primera_comida: 'De la bienvenida a la primera comida',
  comida_texto: 'Registrar comida escribiendo',
  comida_voz: 'Registrar comida dictando',
  comida_foto: 'Registrar comida con foto',
  comida_lista: 'Registrar comida con búsqueda, repetir o frecuentes',
  regreso: 'Regreso',
};
const LABEL: Record<string, string> = {
  '1': 'Paso 1',
  '2': 'Paso 2',
  '3': 'Paso 3',
  fin: 'Terminada',
  '1h': 'Hasta 1 hora',
  '24h': '1 a 24 horas',
  '3d': '1 a 3 días',
  '7d': '3 a 7 días',
  despues: 'Más de 7 días',
  '7-13': 'Entre 7 y 13 días después',
};

/** Conteos de uso para quien revisa; el servidor ya oculta los números chicos. */
export function MedicionUx() {
  const [report, setReport] = useState<UxReport | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    apiJson<UxReport>('/api/ux/report')
      .then(setReport)
      .catch((err) =>
        setError(
          (err as { status?: number }).status === 403
            ? 'Solo los revisores pueden ver esta sección.'
            : 'No se pudo cargar. Revisa tu conexión.',
        ),
      );
  }, []);
  const events = report ? [...new Set(report.rows.map((r) => r.event))] : [];
  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          class="back-btn"
          href="/perfil"
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            navigateBack('/perfil');
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Uso de la app</h1>
        </div>
      </header>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      {!report && !error && <p class="muted">Cargando…</p>}
      {report && (
        <p class="muted">
          Desde el {formatShortDateEs(report.since)}, solo de quien aceptó. «Menos de {UX_MIN}» incluye cero. Cuenta
          teléfonos, no personas.
        </p>
      )}
      {events.map((ev) => (
        <section class="card" key={ev} aria-label={TITLE[ev]}>
          <h2>{TITLE[ev]}</h2>
          <dl class="ux-counts">
            {report!.rows
              .filter((r) => r.event === ev)
              .map((r) => (
                <div key={r.bucket}>
                  <dt>{LABEL[r.bucket] ?? `${r.bucket} segundos`}</dt>
                  <dd class="num">{r.n ?? `Menos de ${UX_MIN}`}</dd>
                </div>
              ))}
          </dl>
        </section>
      ))}
    </main>
  );
}
