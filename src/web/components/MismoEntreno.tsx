import { useEffect, useRef, useState } from 'preact/hooks';
import { sportOf } from '../../shared/exercise-library';
import { ACTIVITY_LABEL } from '../../shared/workout-metrics';
import type { Row } from '../db/local';
import { linkWatch, refuseWatch, watchQuestions } from '../db/workout-edit';
import { getUserTz } from '../today';
import { distanceLabel } from '../units';

/** Entrenos de un día (o de todo el historial) que quizá sean uno del reloj. Se vuelve a leer cuando cambia `seen`. */
export function useWatchQuestions(seen: unknown, date?: string): Map<string, Row[]> {
  const [q, setQ] = useState<Map<string, Row[]>>(() => new Map());
  useEffect(() => {
    let off = false;
    watchQuestions(date)
      .then((m) => {
        if (!off) setQ(m);
      })
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [seen, date]);
  return q;
}

const hourOf = (at: unknown): string | null => {
  const t = Date.parse(String(at ?? ''));
  return Number.isNaN(t)
    ? null
    : new Intl.DateTimeFormat('es-MX', { timeZone: getUserTz(), hour: 'numeric', minute: '2-digit' }).format(
        new Date(t),
      );
};

const describe = (w: Row): string =>
  [
    ACTIVITY_LABEL[String(w.activity ?? 'otro')] ?? 'Entreno',
    hourOf(w.started_at),
    `${Math.round(Number(w.duration_min))} min`,
    Number(w.distance_m) > 0 ? distanceLabel(Number(w.distance_m), sportOf(w as never) === 'alberca') : null,
  ]
    .filter(Boolean)
    .join(' · ');

/** «¿Es el mismo que marcó tu reloj?» bajo un entreno registrado a mano. Nada se une sin un toque. */
export function MismoEntreno({
  id,
  label,
  watches,
  onChange,
  show,
}: {
  id: string;
  label: string;
  watches: Row[];
  onChange: () => unknown;
  show: (msg: string, undo?: () => void) => void;
}) {
  const busy = useRef(false);
  const run = (fn: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    void (async () => {
      await fn();
      await onChange();
    })()
      .catch(() => show('No se pudo guardar. Intenta de nuevo.'))
      .finally(() => {
        busy.current = false;
      });
  };
  const link = (watchId: string) =>
    run(async () => {
      const undo = await linkWatch(id, watchId);
      show(
        'Unido con el del reloj',
        () =>
          void (async () => {
            if (await undo().catch(() => false)) await onChange();
            else show('No se pudo deshacer.');
          })(),
      );
    });
  const many = watches.length > 1;
  return (
    <div class="same-workout" role="group" aria-label={`${label}: ¿es el mismo que marcó tu reloj?`}>
      <p>
        <strong>{many ? '¿Es uno de los que marcó tu reloj?' : '¿Es el mismo que marcó tu reloj?'}</strong>
      </p>
      {!many && <p class="muted num">{describe(watches[0]!)}</p>}
      <div class="item-row">
        {many ? (
          watches.map((w) => (
            <button key={w.id} type="button" class="btn" onClick={() => link(w.id)}>
              {describe(w)}
            </button>
          ))
        ) : (
          <button type="button" class="btn" onClick={() => link(watches[0]!.id)}>
            Sí, unir
          </button>
        )}
        <button
          type="button"
          class="link"
          onClick={() =>
            run(() =>
              refuseWatch(
                id,
                watches.map((w) => w.id),
              ),
            )
          }
        >
          {many ? 'No, ninguno' : 'No, son dos'}
        </button>
      </div>
    </div>
  );
}
