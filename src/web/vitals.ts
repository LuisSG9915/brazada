import { formatHours } from '../shared/sleep';

/** Reglas de «Tu cuerpo hoy»: qué anillos se muestran y con qué valores. Sin diagnósticos ni metas. */
export type VitalId = 'sueno' | 'fc' | 'respiracion' | 'medicinas' | 'ciclo';

export interface VitalSpec {
  id: VitalId;
  label: string;
  value: string;
  pct: number;
  href: string;
  aria: string;
}

export interface VitalsInput {
  sleepScore: number | null;
  restingHr: number | null;
  /** Horas dormidas; cubren el anillo cuando la noche no trae fases y no hay puntuación. */
  sleepHours?: number | null;
  breathMinutes: number;
  medsActive: number;
  medsTaken: number;
  minor: boolean;
  cycleHasLogs: boolean;
  cycleDay: number | null;
  /** Falso al ver un día pasado: los textos dicen «ese día» en vez de «hoy». */
  isToday: boolean;
  /** Día que se está viendo (AAAA-MM-DD). */
  date: string;
}

export function buildVitals(i: VitalsInput): VitalSpec[] {
  const out: VitalSpec[] = [];
  const sleepHref = i.isToday ? '/sueno' : `/sueno?date=${i.date}`;
  // FC, respiración y ciclo no tienen meta: sin arco, para que no se lean como «objetivo cumplido».
  const hours = i.sleepScore == null && i.sleepHours != null ? Math.round(i.sleepHours * 60) : null;
  out.push(
    hours != null
      ? {
          id: 'sueno',
          label: 'Sueño',
          value: `${Math.floor(hours / 60)}:${String(hours % 60).padStart(2, '0')}`,
          pct: 0,
          href: sleepHref,
          aria: `Sueño, ${formatHours(hours / 60)}, ver detalle`,
        }
      : i.sleepScore != null
        ? {
            id: 'sueno',
            label: 'Sueño',
            value: String(i.sleepScore),
            pct: i.sleepScore,
            href: sleepHref,
            aria: `Sueño, puntuación ${i.sleepScore}, ver detalle`,
          }
        : {
            id: 'sueno',
            label: 'Sueño',
            value: '—',
            pct: 0,
            href: sleepHref,
            aria: 'Sueño, sin datos de anoche, ver detalle',
          },
  );
  out.push(
    i.restingHr != null
      ? {
          id: 'fc',
          label: 'FC reposo',
          value: String(i.restingHr),
          pct: 0,
          href: sleepHref,
          aria: `Frecuencia cardiaca en reposo, ${i.restingHr} latidos por minuto, ver detalle`,
        }
      : {
          id: 'fc',
          label: 'FC reposo',
          value: '—',
          pct: 0,
          href: sleepHref,
          aria: 'Frecuencia cardiaca en reposo, sin datos, ver detalle',
        },
  );
  // Las sesiones guardan décimas y su suma arrastra decimales (6.1000000000000005): en el anillo van minutos enteros.
  const breathMin = Math.round(i.breathMinutes);
  out.push({
    id: 'respiracion',
    label: 'Respirar',
    value: `${breathMin}m`,
    pct: 0,
    href: '/respiracion',
    aria: i.isToday
      ? `Respiración, ${breathMin} minutos hoy, empezar una sesión`
      : `Respiración, ${breathMin} minutos ese día, abrir`,
  });
  if (i.medsActive > 0 && !i.minor) {
    out.push({
      id: 'medicinas',
      label: 'Medicinas',
      value: `${i.medsTaken}/${i.medsActive}`,
      pct: (i.medsTaken / i.medsActive) * 100,
      href: i.isToday ? '/medicamentos?desde=hoy' : `/medicamentos?desde=hoy&date=${i.date}`,
      aria: `Medicinas, ${i.medsTaken} de ${i.medsActive} tomadas ${i.isToday ? 'hoy' : 'ese día'}`,
    });
  }
  if (i.cycleHasLogs) {
    out.push(
      i.cycleDay != null
        ? {
            id: 'ciclo',
            label: 'Ciclo',
            value: `D${i.cycleDay}`,
            pct: 0,
            href: '/ciclo',
            aria: `Ciclo, día ${i.cycleDay}, ver detalle`,
          }
        : { id: 'ciclo', label: 'Ciclo', value: '+', pct: 0, href: '/ciclo', aria: 'Ciclo, registrar' },
    );
  }
  return out;
}
