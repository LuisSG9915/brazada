import { useEffect, useState } from 'preact/hooks';
import { localDb } from '../db/local';
import { activeMeds, takenIds, MEDS_EVENT } from '../meds';
import { DATA_PULLED_EVENT } from '../sync-status';
import { DAY_CHANGED_EVENT } from './QuickLog';
import { todayLocal } from '../today';
import { isMinorProfile } from '../consent-gate';
import { cycleSummary, type CycleLogRow } from '../../shared/cycle';
import type { NightSummary } from '../sleep-night';
import type { Day } from '../day-local';
import { buildVitals, type VitalsInput } from '../vitals';
import { VitalRing } from './VitalRing';

type Loaded = Pick<VitalsInput, 'breathMinutes' | 'medsActive' | 'medsTaken' | 'minor' | 'cycleHasLogs' | 'cycleDay'>;
const EMPTY: Loaded = {
  breathMinutes: 0,
  medsActive: 0,
  medsTaken: 0,
  minor: false,
  cycleHasLogs: false,
  cycleDay: null,
};

async function load(date: string): Promise<Loaded> {
  const [practice, cycle, meds, taken, minor] = await Promise.all([
    localDb
      .table('practice_log')
      .toArray()
      .catch(() => []),
    localDb
      .table('cycle_log')
      .toArray()
      .catch(() => []),
    activeMeds(),
    takenIds(date),
    isMinorProfile(),
  ]);
  const breathMinutes = (
    practice as { kind?: string; local_date?: string; minutes?: number; deleted_at?: string | null }[]
  )
    .filter((p) => p.kind === 'respiracion' && p.local_date === date && !p.deleted_at)
    .reduce((s, p) => s + (Number(p.minutes) || 0), 0);
  const logs = (cycle as CycleLogRow[]).filter((l) => !l.deleted_at);
  return {
    breathMinutes,
    medsActive: meds.length,
    medsTaken: meds.filter((m) => taken.has(m.id)).length,
    minor,
    cycleHasLogs: logs.length > 0,
    cycleDay: logs.length > 0 ? cycleSummary(logs, date).dayOfCycle : null,
  };
}

/** «Tu cuerpo hoy»: fila de anillos con lo vital del día. Todo sale de lo guardado en el teléfono. */
export function VitalsStrip({
  date,
  night,
  wellness,
}: {
  date: string;
  night: NightSummary | null | undefined;
  wellness: Day['wellness'];
}) {
  const [data, setData] = useState<Loaded>(EMPTY);
  useEffect(() => {
    let off = false;
    setData(EMPTY);
    const reload = () => {
      void load(date)
        .then((d) => {
          if (!off) setData(d);
        })
        .catch(() => undefined);
    };
    reload();
    window.addEventListener(MEDS_EVENT, reload);
    window.addEventListener(DAY_CHANGED_EVENT, reload);
    window.addEventListener(DATA_PULLED_EVENT, reload);
    return () => {
      off = true;
      window.removeEventListener(DATA_PULLED_EVENT, reload);
      window.removeEventListener(MEDS_EVENT, reload);
      window.removeEventListener(DAY_CHANGED_EVENT, reload);
    };
  }, [date]);

  const isToday = date === todayLocal();
  const specs = buildVitals({
    sleepScore: night?.score ?? null,
    restingHr: wellness?.resting_hr ?? null,
    sleepHours: wellness?.sleep_h ?? null,
    isToday,
    date,
    ...data,
  });
  return (
    <section class="vitals-strip" aria-labelledby="vitals-title">
      <h2 id="vitals-title">{isToday ? 'Tu cuerpo hoy' : 'Tu cuerpo ese día'}</h2>
      <div class="vitals-row">
        {specs.map((s) => (
          <VitalRing key={s.id} spec={s} />
        ))}
      </div>
    </section>
  );
}
