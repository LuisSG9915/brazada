import { useEffect, useState } from 'preact/hooks';
import { formatShortDateEs, localDate } from '../../shared/dates';
import { postcards, type Postcard, type PostcardMeal, type PostcardWorkout } from '../../shared/postcards';
import type { Progress } from '../../shared/progress';
import { navigateBack } from '../back';
import { localDb } from '../db/local';
import { isGentleMode } from '../gentle-mode';
import { DATA_PULLED_EVENT } from '../sync-status';
import { getUserTz, todayLocal } from '../today';
import { IconBack } from './Icons';
import { PostcardArt } from './PostcardArt';
import { Sheet } from './Sheet';

type Row = { deleted_at?: string | null };
const alive = async <T,>(table: string) =>
  ((await localDb.table(table).toArray()) as (T & Row)[]).filter((r) => !r.deleted_at);

/** Se calculan con lo guardado en el teléfono, así que funcionan sin conexión. null mientras se lee. */
function usePostcards(): Postcard[] | null {
  const [list, setList] = useState<Postcard[] | null>(null);
  useEffect(() => {
    let off = false;
    const read = () =>
      void Promise.all([alive<PostcardMeal>('meal'), alive<PostcardWorkout>('workout')])
        .then(([meals, workouts]) => {
          // Una comida recién capturada aún no trae la fecha que pone el servidor.
          const dated = meals.map((m) =>
            m.local_date || !m.eaten_at ? m : { ...m, local_date: localDate(m.eaten_at, getUserTz()) },
          );
          if (!off) setList(postcards(dated, workouts, { gentle: isGentleMode() }));
        })
        .catch(() => undefined);
    read();
    window.addEventListener(DATA_PULLED_EVENT, read);
    return () => {
      off = true;
      window.removeEventListener(DATA_PULLED_EVENT, read);
    };
  }, []);
  return list;
}

/** «21 dic», con el año si no es el actual. */
const short = (date: string) =>
  date.slice(0, 4) === todayLocal().slice(0, 4)
    ? formatShortDateEs(date)
    : `${formatShortDateEs(date)} ${date.slice(0, 4)}`;

const inUtc = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', ...options }).format(new Date(`${date}T00:00:00Z`));

const long = (date: string) => inUtc(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

const monthTitle = (date: string) => {
  const text = inUtc(date, { month: 'long', year: 'numeric' });
  return text.charAt(0).toUpperCase() + text.slice(1);
};

function Mini({ card, onOpen }: { card: Postcard; onOpen: (p: Postcard) => void }) {
  return (
    <button type="button" class="postal-open postal-mini" onClick={() => onOpen(card)}>
      <PostcardArt card={card} />
      <strong>{card.title}</strong>
      <span class="muted">{short(card.date)}</span>
    </button>
  );
}

type SheetProps = { card: Postcard; from: 'progreso' | 'postales'; onClose: () => void };

function PostcardSheet({ card, from, onClose }: SheetProps) {
  return (
    <Sheet title={card.title} onClose={onClose}>
      <PostcardArt card={card} stamp={formatShortDateEs(card.date)} />
      <p class="muted breath-sheet-note">{long(card.date)}</p>
      <p>{card.message}</p>
      {card.workoutId && (
        <a class="btn full" href={`/entreno/editar/${card.workoutId}?desde=${from}`}>
          Ver ese entreno
        </a>
      )}
    </Sheet>
  );
}

/** En Progreso: la última postal en grande y las tres anteriores. */
export function PostcardsCard({ totals }: { totals: Progress['totals'] }) {
  const list = usePostcards();
  const [open, setOpen] = useState<Postcard | null>(null);
  const first = list?.[0];
  // Sin nada local pero con registros en el servidor: todavía están bajando.
  const pending = !list || (!first && (totals.logged_days > 0 || totals.workouts > 0));
  return (
    <section class="card" aria-label="Tus postales">
      <div class="section-head">
        <h2>Tus postales</h2>
        {list && list.length > 4 && (
          <a class="link" href="/progreso/postales">
            Ver las {list.length}
          </a>
        )}
      </div>
      {first ? (
        <>
          <button type="button" class="postal-open" onClick={() => setOpen(first)}>
            <PostcardArt card={first} stamp={formatShortDateEs(first.date)} />
            <span class="postal-caption">
              <strong>{first.title}</strong>
              <span class="muted">{short(first.date)}</span>
            </span>
          </button>
          {list.length > 1 && (
            <div class="postal-previous">
              {list.slice(1, 4).map((p) => (
                <Mini key={p.id} card={p} onOpen={setOpen} />
              ))}
            </div>
          )}
        </>
      ) : pending ? (
        <p class="muted">Cargando tus postales…</p>
      ) : (
        <>
          <div class="postal-blank" aria-hidden="true">
            <i />
            <u />
            <u />
            <u />
          </div>
          <p>Aquí llegan tus primeras veces: tu primera comida, tu primer entreno, tu primer kilómetro.</p>
          <p class="muted">Cada postal guarda la fecha y lo que hiciste ese día.</p>
        </>
      )}
      {open && <PostcardSheet card={open} from="progreso" onClose={() => setOpen(null)} />}
    </section>
  );
}

/** Todas las postales, por mes. */
export function PostcardsAlbum() {
  const list = usePostcards();
  const [open, setOpen] = useState<Postcard | null>(null);
  const months = [...new Set((list ?? []).map((p) => p.date.slice(0, 7)))];
  return (
    <main class="screen-enter">
      <header class="subbar">
        <button type="button" class="back-btn" onClick={() => navigateBack('/progreso')} aria-label="Volver">
          <IconBack size={20} />
        </button>
        <div class="subbar-title">
          <h1>Tus postales</h1>
        </div>
      </header>
      {list?.length === 0 && <p class="muted">Aún no hay postales.</p>}
      {months.map((m) => (
        <section key={m}>
          <h2>{monthTitle(`${m}-01`)}</h2>
          <div class="postal-grid">
            {list!
              .filter((p) => p.date.startsWith(m))
              .map((p) => (
                <Mini key={p.id} card={p} onOpen={setOpen} />
              ))}
          </div>
        </section>
      ))}
      {open && <PostcardSheet card={open} from="postales" onClose={() => setOpen(null)} />}
    </main>
  );
}
