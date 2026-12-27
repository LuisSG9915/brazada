import { Capacitor, registerPlugin } from '@capacitor/core';
import { useState } from 'preact/hooks';
import { apiFetch } from '../api';
import { todayLocal } from '../today';
import { ReauthInline } from './ReauthInline';

interface NativeExportPlugin {
  shareFile(opts: { path: string; filename: string; mimeType: string }): Promise<{ shared: boolean }>;
}
const NativeExport = registerPlugin<NativeExportPlugin>('Export');

const isAndroidNative = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

/** En Android el WebView no descarga blobs: el plugin nativo baja el archivo con la cookie de sesión y lo comparte. */
export async function fetchAndSave(url: string, name: string, mimeType: string) {
  if (isAndroidNative()) {
    await NativeExport.shareFile({ path: url, filename: name, mimeType });
    return;
  }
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

const CSVS = [
  ['meal_items', 'Comidas'],
  ['workouts', 'Entrenos'],
  ['wellness', 'Sueño y bienestar'],
  ['body_metrics', 'Peso'],
] as const;

export function ExportCard() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingReauth, setPendingReauth] = useState<{ url: string; name: string; mimeType: string } | null>(null);
  const get = async (url: string, name: string, mimeType: string) => {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      await fetchAndSave(url, name, mimeType);
    } catch (e) {
      if (e instanceof Error && (e.message === '403' || e.message.includes('(403)'))) {
        setPendingReauth({ url, name, mimeType });
      } else if ((e as Error).name !== 'AbortError') {
        setError('No se pudo exportar. Necesitas señal.');
      }
    }
    setBusy(false);
  };
  return (
    <section class="card" aria-label="Tus datos">
      <h2>Tus datos</h2>
      <button
        type="button"
        class="btn full"
        disabled={busy}
        onClick={() => void get(`/api/export/report/${todayLocal()}`, 'tali-fitness-reporte.html', 'text/html')}
      >
        Reporte de 4 semanas
      </button>
      <p class="muted">Para tu entrenador o nutriólogo. Ábrelo e imprímelo o guárdalo como PDF.</p>
      {!isAndroidNative() && (
        <p>
          <a href={`/api/export/report/${todayLocal()}`} target="_blank" rel="noopener">
            Abrir reporte para imprimir
          </a>
        </p>
      )}
      <button
        type="button"
        class="btn full"
        disabled={busy}
        onClick={() => void get('/api/export/data.json', 'tali-fitness-datos.json', 'application/json')}
      >
        Todo en JSON
      </button>
      {CSVS.map(([t, label]) => (
        <button
          key={t}
          type="button"
          class="link"
          disabled={busy}
          onClick={() => void get(`/api/export/csv/${t}`, `tali-fitness-${t}.csv`, 'text/csv')}
        >
          {label} (CSV)
        </button>
      ))}
      {pendingReauth && (
        <ReauthInline
          reason="Por seguridad, confirma que eres tú antes de descargar todos tus datos."
          onDone={() => {
            const p = pendingReauth;
            setPendingReauth(null);
            void get(p.url, p.name, p.mimeType);
          }}
        />
      )}
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
