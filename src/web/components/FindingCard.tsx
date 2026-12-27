import { useEffect, useState } from 'preact/hooks';
import { forGentleMode, type Finding } from '../../shared/findings';
import { apiJson } from '../api';
import { localDb } from '../db/local';
import { isGentleMode } from '../gentle-mode';

const CACHE_KEY = 'findings:first';

/** Un patrón real de los datos de la persona. Sin evidencia suficiente no se muestra nada. */
export function FindingCard({ today }: { today: string }) {
  const [finding, setFinding] = useState<Finding | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const cached = (await localDb.meta.get(CACHE_KEY))?.value as Finding | undefined;
      // La copia guardada puede ser de antes de activar el modo suave.
      if (alive && cached?.title && (!isGentleMode() || forGentleMode([cached]).length)) setFinding(cached);
      const res = await apiJson<{ findings?: Finding[] }>(`/api/progress/findings/${today}`);
      if (!Array.isArray(res?.findings)) return;
      const first = (isGentleMode() ? forGentleMode(res.findings) : res.findings)[0] ?? null;
      if (first) await localDb.meta.put({ key: CACHE_KEY, value: first });
      else await localDb.meta.delete(CACHE_KEY);
      if (alive) setFinding(first);
    })().catch(() => undefined); // sin señal queda el último guardado
    return () => {
      alive = false;
    };
  }, [today]);

  if (!finding) return null;
  return (
    <a class="card finding-card" href="/hallazgos">
      <span class="finding-kicker">Hallazgo</span>
      <strong class="finding-title">{finding.title}</strong>
      <span>{finding.detail}</span>
      <span class="muted finding-note">Es un patrón de tus datos, no una causa.</span>
    </a>
  );
}
