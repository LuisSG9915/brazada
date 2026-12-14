import { Capacitor } from '@capacitor/core';
import { useState } from 'preact/hooks';
import { apiFetch } from '../api';
import { todayLocal } from '../today';

/** En la app Android `a[download]` no hace nada: se comparte el archivo; en el navegador se descarga. */
async function fetchAndSave(url: string, name: string) {
  const res = await apiFetch(url);
  if (!res.ok) throw new Error(String(res.status));
  const blob = await res.blob();
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: name });
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const CSVS = [['meal_items', 'Comidas'], ['workouts', 'Entrenos'], ['wellness', 'Sueño y bienestar'], ['body_metrics', 'Peso']] as const;

export function ExportCard() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const get = async (url: string, name: string) => {
    if (busy) return;
    setError(''); setBusy(true);
    try { await fetchAndSave(url, name); }
    catch (e) { if ((e as Error).name !== 'AbortError') setError('No se pudo exportar. Necesitas señal.'); }
    setBusy(false);
  };
  // El WebView de Android no descarga blobs ni comparte archivos: un botón que no hace nada sería peor.
  if (Capacitor.isNativePlatform()) {
    return (
      <section class="card" aria-label="Tus datos">
        <h2>Tus datos</h2>
        <p class="muted">Para exportar tus datos o el reporte, entra a Brazada desde el navegador.</p>
      </section>
    );
  }
  return (
    <section class="card" aria-label="Tus datos">
      <h2>Tus datos</h2>
      <button type="button" class="btn full" disabled={busy} onClick={() => void get(`/api/export/report/${todayLocal()}`, 'brazada-reporte.html')}>Reporte de 4 semanas</button>
      <p class="muted">Para tu entrenador o nutriólogo. Ábrelo e imprímelo o guárdalo como PDF.</p>
      <button type="button" class="btn full" disabled={busy} onClick={() => void get('/api/export/data.json', 'brazada-datos.json')}>Todo en JSON</button>
      {CSVS.map(([t, label]) => (
        <button key={t} type="button" class="link" disabled={busy} onClick={() => void get(`/api/export/csv/${t}`, `brazada-${t}.csv`)}>{label} (CSV)</button>
      ))}
      {error && <p class="error" role="alert">{error}</p>}
    </section>
  );
}
