import { useEffect, useState } from 'preact/hooks';
import { localDb } from '../db/local';
import { addDays } from '../../shared/dates';
import { CRISIS_RESOURCES_LINE } from '../../shared/crisis';
import { sustainedLowMood } from '../../shared/mood-support';
import { todayLocal } from '../today';
import { breathHref, SOS } from '../../shared/breath/recommender';

/** Tarjeta empática cuando el ánimo lleva varios días bajo. No diagnostica ni bloquea nada. */
export function MoodSupportCard() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const today = todayLocal();
    const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
    void localDb
      .table('wellness')
      .toArray()
      .then((rows) => {
        const byDate = new Map(
          rows.filter((r) => !r.deleted_at).map((r) => [String(r.local_date), r.mood == null ? null : Number(r.mood)]),
        );
        setShow(sustainedLowMood(days.map((d) => byDate.get(d) ?? null)));
      })
      .catch(() => undefined);
  }, []);
  if (!show) return null;
  return (
    <section class="card" aria-label="Apoyo" role="note">
      <p>
        Estos días tu ánimo ha estado bajo. No tienes que pasarlo solo/a: hablar con alguien de confianza o con un
        profesional de salud puede ayudar.
      </p>
      <p class="muted">{CRISIS_RESOURCES_LINE}</p>
      <a class="btn" href={breathHref(SOS)}>
        Respirar 90 segundos
      </a>
    </section>
  );
}
