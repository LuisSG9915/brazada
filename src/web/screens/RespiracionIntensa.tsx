import { useEffect, useRef, useState } from 'preact/hooks';
import {
  buildSteps,
  HOLD_OPTIONS,
  INTENSE,
  INTENSE_IDS,
  stepsMs,
  type HoldSec,
  type IntenseId,
} from '../../shared/breath/intense';
import { apneaWaitMs, intenseAccess, type IntenseAccess } from '../../shared/breath/intense-guard';
import { MOOD_LOW } from '../../shared/breath/recommender';
import { CRISIS_RESOURCES_LINE } from '../../shared/crisis';
import { newId } from '../../shared/ids';
import { navigateBack } from '../back';
import { MoodRow } from '../breath/BreathSettingsSheet';
import { hapticsSupported } from '../breath/haptics';
import { lastFastAt, noteIntenseStart } from '../breath/intense-store';
import { IntenseSessionView } from '../breath/IntenseSessionView';
import { loadPrefs } from '../breath/presets';
import { useBreathCare } from '../breath/use-care';
import { useIntenseRun, type IntenseSummary } from '../breath/use-intense-run';
import { IconBack } from '../components/Icons';
import { isConfirmedAdultProfile } from '../consent-gate';
import { save } from '../db/local';
import { syncNow } from '../db/sync';
import { todayLocal } from '../today';

const MIN_SAVE_MS = 30_000;
/** Respiraciones por minuto de Conectada; en las demás un promedio no significa nada. */
const CONNECTED_RATE = 15;

const CLOSED_TEXT: Record<Exclude<IntenseAccess, 'ok'>, string> = {
  cargando: 'Leyendo tu perfil…',
  no_adulto: 'Solo para mayores de 18 años, con fecha de nacimiento en el perfil.',
  perfil: 'No disponible por lo que marcaste en tu perfil.',
  sin_dato: 'No pudimos leer tu perfil, así que no podemos abrir estas prácticas.',
};

const CONFIRMATIONS = [
  'Estoy sentado/a o acostado/a, lejos del agua, sin manejar y con alguien cerca.',
  'No tengo problemas del corazón o pulmonares, presión alta, epilepsia, glaucoma, pánico, embarazo, cirugía reciente ni desmayos previos.',
];
const NONE_CONFIRMED = CONFIRMATIONS.map(() => false);

const mmss = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.round(ms / 1000) % 60).padStart(2, '0')}`;

/**
 * Prácticas intensas: solo adultos, con riesgos y confirmación cada vez. Nada llega aquí por sugerencia ni empieza
 * desde un enlace.
 */
export function RespiracionIntensa() {
  const care = useBreathCare();
  const [adult, setAdult] = useState<boolean | null | 'loading'>('loading');
  const [prefs] = useState(loadPrefs);
  const [id, setId] = useState<IntenseId | null>(null);
  const [holdSec, setHoldSec] = useState<HoldSec>(30);
  const [confirmed, setConfirmed] = useState(NONE_CONFIRMED);
  const [waitMs, setWaitMs] = useState(0);
  const [summary, setSummary] = useState<IntenseSummary | null>(null);
  const [mood, setMood] = useState<number | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const row = useRef<Record<string, unknown> | null>(null);

  useEffect(() => {
    void isConfirmedAdultProfile().then(setAdult);
  }, []);

  const bell = prefs.soundscape !== 'silencio';
  const haptics = prefs.haptics && hapticsSupported();
  const run = useIntenseRun({
    bell,
    haptics,
    onFinish: (s) => {
      setSummary(s);
      setMood(null);
      void persist(s);
    },
  });

  // El final no es una región viva: con el foco en el título, el lector lo lee.
  useEffect(() => {
    if (run.stage === 'done') titleRef.current?.focus();
  }, [run.stage]);

  // Apnea se libera sola al cumplirse la espera, sin salir de la pantalla.
  useEffect(() => {
    if (id !== 'apnea' || run.stage !== 'idle') return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      const now = Date.now();
      const left = apneaWaitMs(lastFastAt(now), now);
      setWaitMs(left);
      if (left > 0) timer = setTimeout(check, left);
    };
    check();
    return () => clearTimeout(timer);
  }, [id, run.stage]);

  const access = intenseAccess(adult, care);
  const waiting = id === 'apnea' && waitMs > 0;
  const canStart = access === 'ok' && id !== null && confirmed.every(Boolean) && !waiting;

  async function commit(next: Record<string, unknown>) {
    row.current = next;
    await save('practice_log', next);
    void syncNow().catch(() => undefined);
  }

  async function persist(s: IntenseSummary) {
    row.current = null;
    if (!id || s.activeMs < MIN_SAVE_MS) return;
    const next: Record<string, unknown> = {
      id: newId(),
      local_date: todayLocal(),
      kind: 'respiracion',
      pattern: id,
      minutes: Math.round(s.activeMs / 6000) / 10,
      duration_sec: Math.round(s.activeMs / 1000),
      cycles: id === 'apnea' ? s.holds : s.breaths,
      trigger_context: 'manual',
      logged_at: new Date().toISOString(),
    };
    if (id === 'conectada') next.rate_guided = CONNECTED_RATE;
    await commit(next);
  }

  async function pickMood(v: number | null) {
    setMood(v);
    if (row.current && v !== null) await commit({ ...row.current, mood_after: v });
  }

  function choose(next: IntenseId) {
    setId(next);
    setHoldSec(30);
    setConfirmed(NONE_CONFIRMED);
  }

  function begin() {
    const now = Date.now();
    // Se vuelve a mirar todo aquí: el botón pudo quedar activo con datos viejos.
    if (!canStart || !id || (id === 'apnea' && apneaWaitMs(lastFastAt(now), now) > 0)) return;
    noteIntenseStart(id, now);
    setSummary(null);
    run.start(buildSteps(id, holdSec));
    // La confirmación y la retención valen para una sola vez, también si la cuenta se cancela.
    setConfirmed(NONE_CONFIRMED);
    setHoldSec(30);
  }

  if (id && (run.stage === 'countdown' || run.stage === 'running')) return <IntenseSessionView run={run} id={id} />;

  if (run.stage === 'done' && summary) {
    return (
      <main class="screen-enter">
        <header class="subbar">
          <div class="subbar-title">
            <h1>Prácticas intensas</h1>
          </div>
        </header>
        <section class="card breath-summary" aria-label="Final de la práctica">
          <h2 ref={titleRef} tabIndex={-1}>
            {summary.completed ? 'Práctica completada' : 'Práctica terminada'}
          </h2>
          <p>Quédate sentado/a un momento antes de levantarte.</p>
          {summary.activeMs < MIN_SAVE_MS ? (
            <p class="muted">Menos de 30 segundos: no se guardó.</p>
          ) : (
            <>
              <h3>¿Cómo te sientes ahora?</h3>
              <MoodRow label="Cómo te sientes ahora" value={mood} onPick={(v) => void pickMood(v)} />
              {mood !== null && mood <= MOOD_LOW && (
                <p class="muted breath-crisis" role="note">
                  {CRISIS_RESOURCES_LINE}
                </p>
              )}
            </>
          )}
          <div class="row breath-actions">
            <button
              type="button"
              class="btn primary"
              onClick={() => {
                setId(null);
                run.reset();
              }}
            >
              Listo
            </button>
          </div>
        </section>
      </main>
    );
  }

  const practice = id && INTENSE[id];
  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          href="/respiracion"
          class="back"
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            navigateBack('/respiracion');
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Prácticas intensas</h1>
        </div>
      </header>

      {access !== 'ok' ? (
        <section class="card" aria-label="Acceso">
          <p role="status">{CLOSED_TEXT[access]}</p>
        </section>
      ) : (
        <>
          <section class="card" aria-label="Elige una práctica">
            <h2>Solo adultos, con riesgos</h2>
            <p class="muted">Son opcionales. Para calmarte o dormir, usa los ritmos de Respiración.</p>
            <div class="intense-list" role="group" aria-label="Prácticas">
              {INTENSE_IDS.map((p) => (
                <button
                  key={p}
                  type="button"
                  class={id === p ? 'breath-pattern-card on' : 'breath-pattern-card'}
                  aria-pressed={id === p}
                  onClick={() => choose(p)}
                >
                  <span class="breath-pattern-name">{INTENSE[p].label}</span>
                  <span class="muted">{INTENSE[p].description}</span>
                </button>
              ))}
            </div>
          </section>

          {id && practice && (
            <section class="card" aria-label="Antes de empezar">
              <div class="breath-hero-head">
                <h2>{practice.label}</h2>
                <span class="muted num">{mmss(stepsMs(buildSteps(id, holdSec)))}</span>
              </div>
              <div class="breath-safety intense-risk">
                <p>{practice.risk}</p>
                <p>
                  <strong>En el agua o manejando puede ser mortal.</strong>
                </p>
              </div>

              {practice.hasHold && (
                <>
                  <h3 class="breath-group-title">Retención</h3>
                  <div class="chips" role="group" aria-label="Duración de la retención">
                    {HOLD_OPTIONS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        class={holdSec === s ? 'chip on' : 'chip'}
                        aria-pressed={holdSec === s}
                        onClick={() => setHoldSec(s)}
                      >
                        {s} s
                      </button>
                    ))}
                  </div>
                </>
              )}

              {!haptics && (
                <p class="breath-care-note" role="note">
                  {bell
                    ? 'Sin vibración, no cierres los ojos: si el sonido falla, no sabrás cuándo termina cada paso.'
                    : 'Con sonido y vibración apagados, no cierres los ojos: no sabrás cuándo termina cada paso. Puedes activarlos en los Ajustes de Respiración.'}
                </p>
              )}

              {CONFIRMATIONS.map((text, i) => (
                <label key={text} class="intense-confirm">
                  <input
                    type="checkbox"
                    checked={confirmed[i]}
                    onChange={(e) => {
                      const on = (e.target as HTMLInputElement).checked;
                      setConfirmed((c) => c.map((v, k) => (k === i ? on : v)));
                    }}
                  />
                  <span>{text}</span>
                </label>
              ))}

              {waiting && (
                <p class="breath-care-note" role="status">
                  Espera un rato: no conviene aguantar la respiración después de respirar rápido.
                </p>
              )}
              <div class="row breath-actions">
                <button type="button" class="btn primary full" disabled={!canStart} onClick={begin}>
                  Empezar
                </button>
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}
