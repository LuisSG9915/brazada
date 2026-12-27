import { useId, useState } from 'preact/hooks';
import type { Progress } from '../../shared/progress';

const SAVED_KEY = 'brazada.saved_postcards';

type Postcard = {
  id: string;
  title: string;
  subtitle: string;
  detail: string;
  art: 'swim' | 'workout' | 'days';
};

function readSaved(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeSaved(ids: string[]): void {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(ids));
  } catch {
    /* sin almacenamiento */
  }
}

function PostcardArt({ kind, title }: { kind: Postcard['art']; title: string }) {
  const id = useId();
  if (kind === 'swim') {
    return (
      <svg class="postcard-art" viewBox="0 0 320 92" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}-g`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#9ec1b0" />
            <stop offset="100%" stop-color="#74c6d6" />
          </linearGradient>
        </defs>
        <rect width="320" height="92" fill={`url(#${id}-g)`} />
        <line
          x1="0"
          y1="28"
          x2="320"
          y2="28"
          stroke="#fffdf9"
          stroke-width="1.6"
          stroke-dasharray="6 4"
          opacity="0.68"
        />
        <line
          x1="0"
          y1="62"
          x2="320"
          y2="62"
          stroke="#fffdf9"
          stroke-width="1.6"
          stroke-dasharray="6 4"
          opacity="0.68"
        />
        <g transform="translate(256 46)">
          <path
            d="M-12 3 C-12 -10, 12 -10, 12 3 C12 10, -12 10, -12 3 Z"
            fill="#faf0e2"
            stroke="#28221e"
            stroke-width="1.2"
          />
          <path d="M-8 -5 C-13 -12, -7 -14, -4 -9 Z" fill="#5e8d68" />
          <path d="M8 -5 C13 -12, 7 -14, 4 -9 Z" fill="#5e8d68" />
          <rect
            x="-8"
            y="-3"
            width="6.5"
            height="5"
            rx="2.5"
            fill="#fffdf9"
            fill-opacity="0.72"
            stroke="#3d405b"
            stroke-width="1.3"
          />
          <rect
            x="1.5"
            y="-3"
            width="6.5"
            height="5"
            rx="2.5"
            fill="#fffdf9"
            fill-opacity="0.72"
            stroke="#3d405b"
            stroke-width="1.3"
          />
        </g>
        <text x="16" y="51" class="postcard-art-text">
          {title}
        </text>
      </svg>
    );
  }
  if (kind === 'workout') {
    return (
      <svg class="postcard-art" viewBox="0 0 320 92" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}-w`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#f2b892" />
            <stop offset="100%" stop-color="#fbe3cc" />
          </linearGradient>
        </defs>
        <rect width="320" height="92" fill={`url(#${id}-w)`} />
        <circle cx="268" cy="30" r="14" fill="#fff6df" opacity="0.85" />
        <path d="M0 68 Q95 44 190 64 T320 56 V92 H0 Z" fill="#8fa88b" opacity="0.82" />
        <text x="16" y="48" class="postcard-art-text">
          {title}
        </text>
      </svg>
    );
  }
  return (
    <svg class="postcard-art" viewBox="0 0 320 92" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-d`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#dfece4" />
          <stop offset="100%" stop-color="#c9d5c4" />
        </linearGradient>
      </defs>
      <rect width="320" height="92" fill={`url(#${id}-d)`} />
      <path d="M254 68 C246 48, 256 28, 272 24 C272 44, 266 60, 254 68 Z" fill="#4f6f52" opacity="0.85" />
      <path d="M262 68 C276 54, 286 38, 284 22 C270 30, 262 46, 262 68 Z" fill="#8fb392" opacity="0.85" />
      <text x="16" y="51" class="postcard-art-text">
        {title}
      </text>
    </svg>
  );
}

/** Postales de recuerdos generadas a partir de los acumulados reales del usuario. */
export function PostalesCard({ totals }: { totals: Progress['totals'] }) {
  const [savedIds, setSavedIds] = useState<string[]>(readSaved);
  const [openIds, setOpenIds] = useState<string[]>([]);

  const cards: Postcard[] = [];
  if (totals.swim_m >= 1000) {
    cards.push({
      id: 'swim-km',
      title: `${(totals.swim_m / 1000).toFixed(1)} km en el agua`,
      subtitle: 'Recuerdo de alberca',
      detail: `Has sumado ${totals.swim_m.toLocaleString('es-MX')} m nadados a tu propio ritmo.`,
      art: 'swim',
    });
  }
  if (totals.workouts >= 1) {
    cards.push({
      id: 'workouts-care',
      title: `${totals.workouts} ${totals.workouts === 1 ? 'entreno cuidado' : 'entrenos cuidados'}`,
      subtitle: 'Movimiento constante',
      detail: 'Cada sesión que elegiste hacer —larga o suave— forma parte de tu camino.',
      art: 'workout',
    });
  }
  if (totals.logged_days >= 7) {
    cards.push({
      id: 'days-together',
      title: `${totals.logged_days} días acompañados`,
      subtitle: 'Presencia tranquila',
      detail: 'Llevas varios días registrando cómo comes, descansas y te sientes.',
      art: 'days',
    });
  }

  function toggleSave(id: string) {
    setSavedIds((cur) => {
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      writeSaved(next);
      return next;
    });
  }

  function toggleOpen(id: string) {
    setOpenIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  return (
    <section class="card" aria-label="Tus postales">
      <div class="section-head">
        <h2>Tus postales</h2>
        <span class="muted num">
          {cards.length} {cards.length === 1 ? 'recuerdo' : 'recuerdos'}
        </span>
      </div>
      {cards.length === 0 ? (
        <p class="muted">
          Tus primeras postales aparecerán aquí conforme sumes días tranquilos de comida, agua o movimiento.
        </p>
      ) : (
        <div class="postcards-list">
          {cards.map((c) => {
            const isSaved = savedIds.includes(c.id);
            const isOpen = openIds.includes(c.id);
            return (
              <article key={c.id} class="postcard">
                <PostcardArt kind={c.art} title={c.title} />
                <div class="postcard-body">
                  <div>
                    <h3 class="postcard-title">{c.title}</h3>
                    <p class="muted postcard-sub">{c.subtitle}</p>
                  </div>
                  {isOpen && <p class="postcard-detail">{c.detail}</p>}
                  <div class="postcard-actions">
                    <button
                      type="button"
                      class={`chip${isOpen ? ' on' : ''}`}
                      aria-pressed={isOpen}
                      onClick={() => toggleOpen(c.id)}
                    >
                      {isOpen ? 'Ocultar postal' : 'Ver postal'}
                    </button>
                    <button
                      type="button"
                      class={`chip${isSaved ? ' on' : ''}`}
                      aria-pressed={isSaved}
                      onClick={() => toggleSave(c.id)}
                    >
                      {isSaved ? 'Guardada ✓' : 'Guardar'}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
