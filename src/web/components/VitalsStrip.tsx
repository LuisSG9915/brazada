import { useEffect, useState } from 'preact/hooks';
import { localDb } from '../db/local';
import { activeMeds, takenIds } from '../meds';
import { isMinorProfile } from '../consent-gate';
import { cycleSummary, type CycleLogRow } from '../../shared/cycle';
import type { NightSummary } from '../sleep-night';
import type { Day } from '../day-local';
import { buildVitals, type VitalsInput } from '../vitals';
import { VitalRing } from './VitalRing';

type Loaded = Pick<VitalsInput, 'breathMinutes' | 'medsActive' | 'medsTaken' | 'minor' | 'cycleHasLogs' | 'cycleDay'>;
const EMPTY: Loaded = { breathMinutes: 0, medsActive: 0, medsTaken: 0, minor: false, cycleHasLogs: false, cycleDay: null };

async function load(date: string): Promise<Loaded> {
  const [practice, cycle, meds, taken, minor] = await Promise.all([
    localDb.table('practice_log').toArray().catch(() => []),
    localDb.table('cycle_log').toArray().catch(() => []),
    activeMeds(),
    takenIds(date),
    isMinorProfile(),
  ]);
  const breathMinutes = (practice as { kind?: string; local_date?: string; minutes?: number; deleted_at?: string | null }[])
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
export function VitalsStrip({ date, night, wellness }: { date: string; night: NightSummary | null | undefined; wellness: Day['wellness'] }) {
  const [data, setData] = useState<Loaded>(EMPTY);
  useEffect(() => {
    let off = false;
    void load(date).then((d) => { if (!off) setData(d); }).catch(() => undefined);
    return () => { off = true; };
  }, [date]);

  const specs = buildVitals({ sleepScore: night?.score ?? null, restingHr: wellness?.resting_hr ?? null, ...data });
  return (
    <section class="vitals-strip" aria-label="Tu cuerpo hoy">
      <h2>Tu cuerpo hoy</h2>
      <div class="vitals-row">
        {specs.map((s) => <VitalRing key={s.id} spec={s} />)}
      </div>
    </section>
  );
}
