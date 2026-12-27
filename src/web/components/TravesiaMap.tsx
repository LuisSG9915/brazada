import { useState } from 'preact/hooks';
import { TRAVESIAS, travesiaGoal, travesiaProgress } from '../../shared/progress';

const STOPS: readonly { id: (typeof TRAVESIAS)[number]['id']; short: string; x: number; y: number }[] = [
  { id: '1k', short: '1 km', x: 42, y: 84 },
  { id: '5k', short: '5 km', x: 112, y: 60 },
  { id: 'cozumel', short: 'Cozumel', x: 194, y: 74 },
  { id: 'mancha', short: 'La Mancha', x: 278, y: 50 },
];

function taliPosition(km: number): { x: number; y: number } {
  if (km <= 0) return { x: 24, y: 92 };
  const pts = [{ km: 0, x: 24, y: 92 }, ...TRAVESIAS.map((t, i) => ({ km: t.km, x: STOPS[i].x, y: STOPS[i].y }))];
  const last = pts[pts.length - 1];
  if (km >= last.km) return { x: last.x, y: last.y };
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (km >= a.km && km <= b.km) {
      const t = (km - a.km) / Math.max(0.001, b.km - a.km);
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
  }
  return { x: 24, y: 92 };
}

/** Mapa SVG interactivo de las travesías reales en el agua. */
export function TravesiaMap({ swimM }: { swimM: number }) {
  const km = Math.max(0, swimM / 1000);
  const trav = travesiaProgress(swimM);
  const initialId = trav.next?.id ?? TRAVESIAS[TRAVESIAS.length - 1].id;
  const [selectedId, setSelectedId] = useState<(typeof TRAVESIAS)[number]['id']>(initialId);

  const pos = taliPosition(km);
  const selected = TRAVESIAS.find((t) => t.id === selectedId) ?? TRAVESIAS[0];
  const kmDisplay = Math.round(km * 10) / 10;
  const remainingKm = km >= selected.km ? 0 : Math.max(0.1, Math.round((selected.km - kmDisplay) * 10) / 10);

  const noteText =
    remainingKm === 0
      ? `${travesiaGoal(selected)} completados a tu ritmo.`
      : `Llevas ${kmDisplay.toFixed(1)} km acumulados · a ${remainingKm.toFixed(1)} km de ${travesiaGoal(selected)}.`;

  return (
    <div class="travesia-block">
      <div class="travesia-map-wrap">
        <svg
          class="travesia-map-svg"
          viewBox="0 0 320 136"
          role="img"
          aria-label={`Mapa de travesías: ${km.toFixed(1)} kilómetros nadados`}
        >
          <path class="travesia-coast-top" d="M0 16 Q64 28 112 18 T220 26 T320 14 L320 0 L0 0 Z" />
          <path class="travesia-coast-bot" d="M0 112 Q82 96 154 110 T320 102 L320 136 L0 136 Z" />
          <path class="travesia-waves" d="M24 54 Q36 50 48 54 M208 44 Q220 40 232 44 M254 88 Q266 84 278 88" />
          <path class="travesia-route" d="M24 92 L42 84 L112 60 L194 74 L278 50" />

          {TRAVESIAS.map((t, i) => {
            const s = STOPS[i];
            const done = km >= t.km;
            const active = selectedId === t.id;
            return (
              <g key={t.id} transform={`translate(${s.x}, ${s.y})`}>
                <circle r={active ? 8 : 6.5} class={`travesia-dot${done ? ' done' : active ? ' active' : ''}`} />
                {done && (
                  <path
                    d="M-2.8 0 L-0.8 2.2 L3 -2.2"
                    fill="none"
                    stroke="var(--foam)"
                    stroke-width="1.6"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                )}
                <text x={i === STOPS.length - 1 ? -8 : 0} y="19" class="travesia-stop-text" text-anchor="middle">
                  {s.short}
                </text>
              </g>
            );
          })}

          <g transform={`translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`}>
            <ellipse cx="0" cy="7" rx="13" ry="3.5" class="travesia-ripple" />
            <path
              d="M-10 2 C-10 -8, 10 -8, 10 2 C10 7, -10 7, -10 2 Z"
              fill="#faf0e2"
              stroke="#28221e"
              stroke-width="1.2"
            />
            <path d="M-7 -5 C-11 -10, -6 -12, -3 -7 Z" fill="#5e8d68" />
            <path d="M7 -5 C11 -10, 6 -12, 3 -7 Z" fill="#5e8d68" />
            <rect
              x="-7.5"
              y="-3"
              width="6"
              height="4.5"
              rx="2.2"
              fill="#7cc0d4"
              fill-opacity="0.75"
              stroke="#28221e"
              stroke-width="1.1"
            />
            <rect
              x="1.5"
              y="-3"
              width="6"
              height="4.5"
              rx="2.2"
              fill="#7cc0d4"
              fill-opacity="0.75"
              stroke="#28221e"
              stroke-width="1.1"
            />
            <text x="0" y="-13" class="travesia-tali-km" text-anchor="middle">
              {km.toFixed(1)} km
            </text>
          </g>
        </svg>
      </div>

      <div class="travesia-stops" role="group" aria-label="Paradas de travesía">
        {TRAVESIAS.map((t, i) => {
          const done = km >= t.km;
          const active = selectedId === t.id;
          return (
            <button
              key={t.id}
              type="button"
              class={`stop-pill${active ? ' on' : ''}`}
              aria-pressed={active}
              onClick={() => setSelectedId(t.id)}
            >
              <span>{STOPS[i].short}</span>
              <span class="num">
                {t.km} km{done ? ' ✓' : ''}
              </span>
            </button>
          );
        })}
      </div>

      <p class="travesia-note" aria-live="polite">
        {noteText}
      </p>
    </div>
  );
}
