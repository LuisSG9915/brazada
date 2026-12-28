import { useEffect, useState } from 'preact/hooks';
import { navigateBack } from '../back';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { todayLocal } from '../today';
import { formatShortDateEs } from '../../shared/dates';
import { CYCLE_ENERGY_NOTE } from '../../shared/mood-support';
import {
  CYCLE_MAX_DAYS,
  CYCLE_SYMPTOMS,
  CYCLEDisclaimer,
  FLOW_LABEL,
  PHASE_LABEL,
  cycleSummary,
  amenorrheaDays,
  AMENORRHEA_NOTE,
  type CycleLogRow,
} from '../../shared/cycle';
import { IconBack, IconChevronLeft, IconChevronRight } from '../components/Icons';

const monthKey = (date: string) => date.slice(0, 7);
const monthTitle = (key: string) => {
  const d = new Date(`${key}-01T12:00:00Z`);
  const t = new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const shiftMonth = (key: string, delta: number) => {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

type Draft = { flow: number | null; symptoms: string[]; notes: string };
const emptyDraft = (): Draft => ({ flow: null, symptoms: [], notes: '' });

/**
 * Ciclo menstrual: calendario mensual, flujo, síntomas, notas y estimación orientativa
 * (promedio, próximo periodo, fase). Guarda offline en la base local; no es método
 * anticonceptivo ni diagnóstico médico.
 */
export function Ciclo() {
  const today = todayLocal();
  const [month, setMonth] = useState(() => monthKey(today));
  const [selected, setSelected] = useState(today);
  const [logs, setLogs] = useState<CycleLogRow[]>([]);
  const [deficitGoal, setDeficitGoal] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [busy, setBusy] = useState(false);

  async function reload() {
    const rows = (await localDb.table('cycle_log').toArray()) as CycleLogRow[];
    setLogs(rows.filter((l) => !l.deleted_at));
  }

  useEffect(() => {
    void reload().catch(() => undefined);
  }, []);
  useEffect(() => {
    void localDb
      .table('profile')
      .get('profile')
      .then((row) => setDeficitGoal(row?.goal === 'perder' || row?.goal === 'recomposicion'))
      .catch(() => undefined);
  }, []);

  // El borrador del día elegido sale del registro guardado (si lo hay).
  useEffect(() => {
    const l = logs.find((x) => x.local_date === selected);
    if (!l) {
      setDraft(emptyDraft());
      return;
    }
    let symptoms: string[] = [];
    try {
      const parsed = JSON.parse(l.symptoms ?? '[]');
      if (Array.isArray(parsed)) symptoms = parsed.filter((s): s is string => typeof s === 'string');
    } catch {
      /* JSON inválido: empieza limpio */
    }
    setDraft({ flow: l.flow ?? null, symptoms, notes: l.notes ?? '' });
  }, [selected, logs]);

  const logByDate = new Map(logs.map((l) => [l.local_date, l]));
  const summary = cycleSummary(logs, today);
  // Más allá del ciclo válido más largo lo probable es que falten registros, no un retraso.
  const stale = summary.dayOfCycle != null && summary.dayOfCycle - 1 > CYCLE_MAX_DAYS;
  const late = summary.daysLate ?? 0;

  const [year, mon] = month.split('-').map(Number);
  const firstWeekday = (new Date(`${month}-01T12:00:00Z`).getUTCDay() + 6) % 7; // lunes = 0
  const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const days = Array.from({ length: daysInMonth }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);

  function toggleSymptom(id: string) {
    setDraft((d) => ({
      ...d,
      symptoms: d.symptoms.includes(id) ? d.symptoms.filter((s) => s !== id) : [...d.symptoms, id],
    }));
  }

  async function saveDay() {
    if (busy) return;
    setBusy(true);
    try {
      const existing = logs.find((l) => l.local_date === selected);
      await save('cycle_log', {
        id: existing?.id ?? newId(),
        local_date: selected,
        flow: draft.flow,
        symptoms: draft.symptoms.length ? JSON.stringify(draft.symptoms) : null,
        notes: draft.notes.trim() || null,
      });
      void syncNow().catch(() => undefined);
      await reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          class="back-btn"
          href="/"
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            navigateBack('/');
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Ciclo</h1>
        </div>
      </header>

      <section class="card" aria-label="Resumen del ciclo">
        <h2>Resumen</h2>
        {summary.starts.length === 0 ? (
          <p class="muted">
            Aún no hay días de sangrado registrados. Marca los días en el calendario para ver la estimación.
          </p>
        ) : (
          <>
            {summary.dayOfCycle != null && (
              <p>
                Día <strong class="num">{summary.dayOfCycle}</strong> del ciclo
                {summary.phase ? <> · {PHASE_LABEL[summary.phase]}</> : null}
              </p>
            )}
            {summary.avgLength != null ? (
              <p class="muted">
                Ciclos de <span class="num">{summary.min}</span> a <span class="num">{summary.max}</span> días ·
                promedio <span class="num">{summary.avgLength}</span> días
                {summary.nextPeriod && !stale && !summary.irregular ? (
                  late > 0 ? (
                    <>
                      {' '}
                      · se esperaba el {formatShortDateEs(summary.nextPeriod)}, hace <span class="num">{late}</span>{' '}
                      {late === 1 ? 'día' : 'días'}
                    </>
                  ) : (
                    <> · próximo periodo estimado: {formatShortDateEs(summary.nextPeriod)}</>
                  )
                ) : null}
              </p>
            ) : (
              <p class="muted">Con dos periodos registrados calculo tu promedio y el próximo periodo estimado.</p>
            )}
            {summary.irregular && !stale && (
              <p class="muted">
                Tus ciclos varían {summary.max! - summary.min!} días entre sí, así que no estimamos una fecha ni la
                ventana fértil. Si es algo nuevo o te preocupa, coméntalo con un profesional de salud.
              </p>
            )}
            {amenorrheaDays(logs, today) != null && (
              <p class="banner banner-alert" role="note">
                {AMENORRHEA_NOTE}
              </p>
            )}
            {(stale || late >= 14) && deficitGoal && (
              <p class="muted" role="note">
                {CYCLE_ENERGY_NOTE}
              </p>
            )}
            {stale && (
              <p class="muted">
                Más de {CYCLE_MAX_DAYS} días sin un inicio registrado. Revisa si falta alguno en el calendario.
              </p>
            )}
          </>
        )}
        <p class="muted ciclo-disclaimer">{CYCLEDisclaimer}</p>
      </section>

      <section class="card" aria-label="Calendario del ciclo">
        <div class="ciclo-month-nav">
          <button
            type="button"
            class="icon-btn"
            aria-label="Mes anterior"
            onClick={() => setMonth((m) => shiftMonth(m, -1))}
          >
            <IconChevronLeft size={20} />
          </button>
          <h2>{monthTitle(month)}</h2>
          <button
            type="button"
            class="icon-btn"
            aria-label="Mes siguiente"
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
          >
            <IconChevronRight size={20} />
          </button>
        </div>
        <div class="ciclo-cal" role="grid" aria-label={`Días de ${monthTitle(month)}`}>
          {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => (
            <span key={i} class="ciclo-dow" aria-hidden="true">
              {d}
            </span>
          ))}
          {Array.from({ length: firstWeekday }, (_, i) => (
            <span key={`p${i}`} aria-hidden="true" />
          ))}
          {days.map((d) => {
            const log = logByDate.get(d);
            const hasFlow = log != null && log.flow != null && log.flow > 0;
            const hasNotes = log != null && (log.flow != null || log.symptoms || log.notes);
            return (
              <button
                key={d}
                type="button"
                class={`ciclo-day${hasFlow ? ' flow' : hasNotes ? ' spot' : ''}${d === selected ? ' sel' : ''}${d === today ? ' today' : ''}`}
                aria-pressed={d === selected}
                aria-label={`${formatShortDateEs(d)}: ${hasFlow ? `sangrado (${FLOW_LABEL[log!.flow!]})` : hasNotes ? 'con notas' : 'sin registro'}`}
                onClick={() => setSelected(d)}
              >
                <span class="num" aria-hidden="true">
                  {Number(d.slice(8))}
                </span>
              </button>
            );
          })}
        </div>
        <p class="ciclo-legend muted">
          <span class="ciclo-day flow" aria-hidden="true" /> sangrado
          <span class="ciclo-day spot" aria-hidden="true" /> síntomas o notas
        </p>
      </section>

      <section class="card" aria-label={`Registro del ${formatShortDateEs(selected)}`}>
        <h2>{formatShortDateEs(selected)}</h2>
        <fieldset class="ciclo-field">
          <legend>Sangrado</legend>
          <div class="chips" role="group" aria-label="Nivel de sangrado">
            {[0, 1, 2, 3, 4].map((v) => (
              <button
                key={v}
                type="button"
                class={draft.flow === v ? 'chip on' : 'chip'}
                aria-pressed={draft.flow === v}
                onClick={() => setDraft((d) => ({ ...d, flow: d.flow === v ? null : v }))}
              >
                {FLOW_LABEL[v]}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset class="ciclo-field">
          <legend>Síntomas</legend>
          <div class="chips" role="group" aria-label="Síntomas">
            {CYCLE_SYMPTOMS.map((s) => (
              <button
                key={s.id}
                type="button"
                class={draft.symptoms.includes(s.id) ? 'chip on' : 'chip'}
                aria-pressed={draft.symptoms.includes(s.id)}
                onClick={() => toggleSymptom(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </fieldset>
        <div class="ciclo-field">
          <label for="ciclo-notes">Notas</label>
          <textarea
            id="ciclo-notes"
            rows={2}
            maxLength={2000}
            value={draft.notes}
            placeholder="Algo que quieras recordar de este día"
            onInput={(e) => setDraft((d) => ({ ...d, notes: (e.target as HTMLTextAreaElement).value }))}
          />
        </div>
        <button type="button" class="btn primary full" disabled={busy} onClick={() => void saveDay()}>
          Guardar día
        </button>
      </section>
    </main>
  );
}
