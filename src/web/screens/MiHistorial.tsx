import { Fragment } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { formatShortDateEs } from '../../shared/dates';
import { historyBuckets, monthAdd, monthDays, type DayValue, type HistoryRange } from '../../shared/history';
import { weightOut, weightUnit } from '../../shared/units';
import { navigateBack } from '../back';
import { IconBack, IconChevronRight } from '../components/Icons';
import { TrendLine } from '../components/TrendLine';
import { firstMonth, loadHistory, loadMonth, type HistoryMetric } from '../db/history';
import { isGentleMode } from '../gentle-mode';
import { todayLocal } from '../today';
import { getUnits } from '../units';
import { ChipGroup } from './Ejercicio';
import { monthLabel } from './HistorialEntrenos';

const RANGES: [HistoryRange, string][] = [
  ['3m', '3 meses'],
  ['1a', '1 año'],
  ['todo', 'Todo'],
];
const METRICS: [HistoryMetric, string][] = [
  ['entreno', 'Entreno'],
  ['peso', 'Peso'],
  ['sueno', 'Sueño'],
  ['proteina', 'Proteína'],
  ['kcal', 'Calorías'],
];
const INFO: Record<HistoryMetric, { title: string; how: 'avg' | 'sum'; note: string; unit: string }> = {
  entreno: { title: 'Minutos de entreno', how: 'sum', note: 'Suma de cada', unit: 'min' },
  peso: { title: 'Peso', how: 'avg', note: 'Promedio de cada', unit: '' },
  sueno: { title: 'Sueño por noche', how: 'avg', note: 'Promedio de cada', unit: 'h' },
  proteina: {
    title: 'Proteína por día',
    how: 'avg',
    note: 'Solo cuentan los días con comidas registradas. Promedio de cada',
    unit: 'g',
  },
  kcal: {
    title: 'Calorías por día',
    how: 'avg',
    note: 'Solo cuentan los días con comidas registradas. Promedio de cada',
    unit: 'kcal',
  },
};
const MONTH = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const short = (key: string) =>
  key.length === 7 ? `${MONTH[Number(key.slice(5)) - 1]} ${key.slice(2, 4)}` : formatShortDateEs(key);

function MonthCalendar({ today }: { today: string }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [first, setFirst] = useState<string | null>(null);
  const [data, setData] = useState<Awaited<ReturnType<typeof loadMonth>> | null>(null);
  useEffect(() => {
    void firstMonth()
      .then(setFirst)
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    let off = false;
    void loadMonth(month)
      .then((d) => {
        if (!off) setData(d);
      })
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [month]);
  const days = monthDays(month);
  const pad = (new Date(`${days[0]}T00:00:00Z`).getUTCDay() + 6) % 7;
  return (
    <section class="card" aria-label="Calendario">
      <div class="section-head">
        <button
          type="button"
          class="back-btn"
          aria-label="Mes anterior"
          disabled={!first || month <= first}
          onClick={() => setMonth(monthAdd(month, -1))}
        >
          <IconBack size={18} />
        </button>
        <h2 aria-live="polite">{monthLabel(month)}</h2>
        <button
          type="button"
          class="back-btn"
          aria-label="Mes siguiente"
          disabled={month >= today.slice(0, 7)}
          onClick={() => setMonth(monthAdd(month, 1))}
        >
          <IconChevronRight size={18} />
        </button>
      </div>
      <div class="cal-head" aria-hidden="true">
        {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      <ul class="cal">
        {Array.from({ length: pad }, (_, i) => (
          <li key={`p${i}`} class="cal-pad" aria-hidden="true" />
        ))}
        {days.map((d) => {
          const meals = data?.meals.has(d),
            work = data?.workouts.has(d);
          const label = `${formatShortDateEs(d)}: ${meals ? 'comidas registradas' : 'sin comidas'}${work ? ', con entreno' : ''}`;
          return (
            <li key={d} class={`cal-day${meals ? ' on' : ''}${work ? ' work' : ''}${d === today ? ' today' : ''} num`}>
              {d <= today && (
                <a href={d === today ? '/' : `/?date=${d}`} aria-label={label}>
                  {Number(d.slice(8))}
                </a>
              )}
            </li>
          );
        })}
      </ul>
      <p class="cal-legend muted">
        <span class="cal-day on" aria-hidden="true" /> comidas <span class="cal-day on work" aria-hidden="true" /> con
        entreno
      </p>
      <p class="muted">Toca un día para verlo completo.</p>
    </section>
  );
}

/** Todo lo registrado, sin el límite de 4 o 12 semanas de Progreso. Se calcula en el teléfono. */
export function MiHistorial() {
  const today = todayLocal(),
    gentle = isGentleMode(),
    units = getUnits();
  const [metric, setMetric] = useState<HistoryMetric>('entreno');
  const [range, setRange] = useState<HistoryRange>('1a');
  const [rows, setRows] = useState<{ metric: HistoryMetric; days: DayValue[] } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let off = false;
    void loadHistory(metric)
      .then((days) => {
        if (!off) {
          setRows({ metric, days });
          setFailed(false);
        }
      })
      .catch(() => {
        if (!off) setFailed(true);
      });
    return () => {
      off = true;
    };
  }, [metric]);
  const info = INFO[metric];
  const unit = metric === 'peso' ? weightUnit(units) : info.unit;
  const out = (v: number) =>
    metric === 'peso' ? Number(weightOut(v, units)) : metric === 'sueno' ? Math.round(v * 10) / 10 : Math.round(v);
  const ready = rows?.metric === metric;
  const buckets = ready
    ? historyBuckets(rows.days, range, today, info.how).map((b) => ({
        ...b,
        value: b.value == null ? null : out(b.value),
      }))
    : [];
  const shown = buckets.filter((b): b is { key: string; value: number } => b.value != null);
  const every = Math.ceil(buckets.length / 5);
  return (
    <main class="screen-enter">
      <header class="subbar">
        <button type="button" class="back-btn" onClick={() => navigateBack('/progreso')} aria-label="Volver">
          <IconBack size={20} />
        </button>
        <div class="subbar-title">
          <h1>Tu historial</h1>
        </div>
      </header>
      <ChipGroup
        label="Dato"
        options={gentle ? METRICS.filter(([m]) => m !== 'peso' && m !== 'kcal') : METRICS}
        value={metric}
        onPick={setMetric}
      />
      <ChipGroup label="Periodo" options={RANGES} value={range} onPick={setRange} />
      <section class="card" aria-label={info.title}>
        {failed && (
          <p class="error" role="alert">
            No se pudo leer tu historial. Cierra la app y vuelve a abrirla.
          </p>
        )}
        {ready && !shown.length && (
          <p class="muted" role="status">
            Aún no hay registros de este dato en el periodo.
          </p>
        )}
        {shown.length > 0 && (
          <>
            <TrendLine
              title={`${info.title} (${unit})`}
              view={buckets.length > 14 ? 'month' : 'week'}
              buckets={buckets}
              fmt={(v) => `${v.toLocaleString('es-MX')} ${unit}`}
              color="var(--lane)"
              label={(key, i) => ((buckets.length - 1 - i) % every === 0 ? short(key) : null)}
            />
            <p class="muted">
              {info.note} {range === '3m' ? 'semana' : 'mes'}.
            </p>
            <details class="more">
              <summary>Ver cifras</summary>
              <dl class="week-stats">
                {[...shown].reverse().map((b) => (
                  <Fragment key={b.key}>
                    <dt>{range === '3m' ? `Semana del ${short(b.key)}` : monthLabel(b.key)}</dt>
                    <dd class="num">
                      {b.value.toLocaleString('es-MX')} {unit}
                    </dd>
                  </Fragment>
                ))}
              </dl>
            </details>
          </>
        )}
      </section>
      <MonthCalendar today={today} />
      <a class="card week-link" href="/entreno/historial">
        <strong>Todos tus entrenos</strong>
        <span class="muted">Mes por mes, con sus series →</span>
      </a>
    </main>
  );
}
