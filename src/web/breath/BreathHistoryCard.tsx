import { useEffect, useState } from 'preact/hooks';
import { addDays, formatShortDateEs } from '../../shared/dates';
import { INTENSE } from '../../shared/breath/intense';
import { BREATH_PATTERNS } from '../../shared/breath/patterns';
import {
  summarizeBreathHistory,
  type BreathHistorySnapshot,
  type PracticeHistoryRow,
} from '../../shared/breath/history';
import { localDb } from '../db/local';
import { todayLocal } from '../today';

const EMPTY_SNAPSHOT: BreathHistorySnapshot = {
  week: { sessions: 0, minutes: 0, moodSamples: 0, avgMoodDelta: null },
  recent: [],
};

const fmtMin = (m: number): string => (Number.isInteger(m) ? String(m) : String(Math.round(m * 10) / 10));
const fmtDelta = (d: number): string => (d > 0 ? `+${d}` : d < 0 ? `−${Math.abs(d)}` : '0');

function patternTitle(pattern: string): string {
  if (pattern === 'libre') return 'Modo libre';
  const titles: Record<string, { label: string } | undefined> = { ...BREATH_PATTERNS, ...INTENSE };
  return titles[pattern]?.label ?? pattern;
}

/**
 * Tarjeta plegable `<details>` con resumen semanal sereno e historial reciente de `practice_log`.
 * Usa el índice `local_date` de Dexie para evitar escaneos completos sin cota.
 */
export function BreathHistoryCard({ refreshKey }: { refreshKey: number }) {
  const [snapshot, setSnapshot] = useState<BreathHistorySnapshot>(EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState(true);
  const date = todayLocal();

  useEffect(() => {
    let alive = true;
    const table = localDb.table('practice_log');
    const weekStart = addDays(date, -6);

    void Promise.all([
      table
        .where('local_date')
        .aboveOrEqual(weekStart)
        .toArray()
        .catch(() => []),
      table
        .orderBy('local_date')
        .reverse()
        .limit(30)
        .toArray()
        .catch(() => []),
    ])
      .then(([weekRows, recentRows]) => {
        if (!alive) return;
        const byId = new Map<string, PracticeHistoryRow>();
        for (const r of [...weekRows, ...recentRows] as PracticeHistoryRow[]) {
          if (r && typeof r.id === 'string') byId.set(r.id, r);
        }
        setSnapshot(summarizeBreathHistory([...byId.values()], date));
      })
      .catch(() => {
        if (alive) setSnapshot(EMPTY_SNAPSHOT);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [date, refreshKey]);

  const { week, recent } = snapshot;
  const summaryText =
    !loading && week.sessions > 0
      ? `Esta semana · ${week.sessions} ${week.sessions === 1 ? 'sesión' : 'sesiones'} · ${fmtMin(week.minutes)} min`
      : 'Tu práctica reciente';

  return (
    <details class="card breath-history">
      <summary class="breath-history-summary">
        <span class="breath-history-title">{summaryText}</span>
      </summary>
      <div class="breath-history-body">
        {week.avgMoodDelta !== null && (
          <p class="breath-history-delta num">
            Ánimo promedio {fmtDelta(week.avgMoodDelta)} en {week.moodSamples} sesiones
          </p>
        )}
        {recent.length === 0 ? (
          <p class="muted breath-history-empty">
            {loading
              ? 'Cargando tu práctica...'
              : 'Aún no hay sesiones guardadas. Cada pausa de 30 s o más aparecerá aquí.'}
          </p>
        ) : (
          <ul class="breath-history-list">
            {recent.map((row) => (
              <li key={row.id} class="breath-history-item">
                <div class="breath-history-main">
                  <strong>{patternTitle(row.pattern)}</strong>
                  <span class="muted">
                    {formatShortDateEs(row.local_date)} · <span class="num">{fmtMin(row.minutes)} min</span>
                  </span>
                </div>
                {typeof row.mood_before === 'number' && typeof row.mood_after === 'number' && (
                  <span class="breath-history-mood num">
                    Ánimo {row.mood_before} → {row.mood_after}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
