import { useEffect, useRef, useState } from 'preact/hooks';
import { navigateBack } from '../back';
import { save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { todayLocal } from '../today';
import { isMinorProfile } from '../consent-gate';
import { MOODS } from '../components/MoodPicker';
import { IconBack } from '../components/Icons';
import { useWakeLock } from '../pool-shared';
import { CRISIS_RESOURCES_LINE } from '../../shared/crisis';
import { SOS, type Suggestion } from '../../shared/breath/recommender';
import { useSuggestion } from '../breath/use-suggestion';
import {
  BREATH_PATTERNS, PATTERN_IDS, airwayHint, boxPhases, patternsByIntent, type BreathIntent, type CatalogPatternId, type PatternId,
} from '../../shared/breath/patterns';
import { phasesError, serializePhases, type Phase, type PhaseType } from '../../shared/breath/phases';
import { hapticsSupported } from '../breath/haptics';
import { addPreset, loadPresets, loadPrefs, savePrefs, type BreathPreset } from '../breath/presets';
import { useBreathRun, type RunSummary } from '../breath/use-run';

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

const INTENT_LABEL: Record<BreathIntent, string> = {
  calmar: 'Calmar', dormir: 'Dormir', energia: 'Energía', enfoque: 'Enfoque', recuperar: 'Recuperar', equilibrio: 'Equilibrio', libre: 'Libre',
};
const INTENT_ORDER: BreathIntent[] = ['calmar', 'dormir', 'energia', 'enfoque', 'recuperar', 'equilibrio'];
const PHASE_TEXT: Record<PhaseType, string> = { inhale: 'Inhala', inhale_topup: 'Un sorbo más', hold: 'Sostén', exhale: 'Exhala' };
const DURATIONS = [1, 1.5, 3, 5, 10];
const durationLabel = (m: number) => (m === 1.5 ? '90 s' : `${m} min`);
/** Una sesión más corta que esto no se guarda. */
const MIN_SAVE_MS = 30_000;
const TRIGGERS = ['manual', 'post_workout', 'sleep', 'sos', 'night'] as const;
type Trigger = (typeof TRIGGERS)[number];

type Free = { inhale: number; hold: number; exhale: number; holdEmpty: number };
const FREE_DEFAULT: Free = { inhale: 4, hold: 0, exhale: 6, holdEmpty: 0 };

function freePhases(f: Free): Phase[] {
  const out: Phase[] = [{ type: 'inhale', ms: f.inhale * 1000 }];
  if (f.hold > 0) out.push({ type: 'hold', ms: f.hold * 1000 });
  out.push({ type: 'exhale', ms: f.exhale * 1000 });
  if (f.holdEmpty > 0) out.push({ type: 'hold', ms: f.holdEmpty * 1000 });
  return out;
}
function toFree(phases: Phase[]): Free {
  const ms = (t: PhaseType, nth = 0) => (phases.filter((p) => p.type === t)[nth]?.ms ?? 0) / 1000;
  return { inhale: ms('inhale'), hold: phases[1]?.type === 'hold' ? phases[1].ms / 1000 : 0, exhale: ms('exhale'), holdEmpty: phases[phases.length - 1]?.type === 'hold' && phases.length > 2 && phases[phases.length - 2]?.type === 'exhale' ? phases[phases.length - 1].ms / 1000 : 0 };
}

function MoodRow({ label, value, onPick }: { label: string; value: number | null; onPick: (v: number | null) => void }) {
  return (
    <div class="breath-mood" role="group" aria-label={label}>
      {MOODS.map((m) => (
        <button key={m.value} type="button" class={value === m.value ? 'chip on' : 'chip'} aria-pressed={value === m.value}
          aria-label={m.label} onClick={() => onPick(value === m.value ? null : m.value)}>
          <span aria-hidden="true">{m.emoji}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * Respiración guiada: Pre (intención, duración, ajustes, cómo llegas) → Durante (cuenta 3-2-1, círculo
 * orgánico con anillo de avance y háptica; un toque muestra los controles) → Post (resumen y cómo sales).
 * La sesión se guarda al terminar, sin red, y se sincroniza después. Sin audio ni XP.
 */
export function Respiracion() {
  const query = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const qPattern = query.get('p') as PatternId | null;
  const qTrigger = query.get('t') as Trigger | null;
  const qMinutes = Number(query.get('m'));

  const [patternId, setPatternId] = useState<PatternId>(qPattern && PATTERN_IDS.includes(qPattern) && qPattern !== 'libre' ? qPattern : 'caja');
  const [boxSec, setBoxSec] = useState(4);
  const [free, setFree] = useState<Free>(FREE_DEFAULT);
  const [presets, setPresets] = useState<BreathPreset[]>(() => loadPresets());
  const [trigger, setTrigger] = useState<Trigger>(qTrigger && TRIGGERS.includes(qTrigger) ? qTrigger : 'manual');
  const [minutes, setMinutes] = useState(DURATIONS.includes(qMinutes) ? qMinutes : 1);
  /** Empezar en cuanto el estado esté aplicado (SOS en un toque). */
  const [autoGo, setAutoGo] = useState(false);
  const suggestion = useSuggestion();
  const [prefs, setPrefs] = useState(() => loadPrefs());
  const [moodBefore, setMoodBefore] = useState<number | null>(null);
  const [moodAfter, setMoodAfter] = useState<number | null>(null);
  const [acked, setAcked] = useState(false);
  const [minor, setMinor] = useState<boolean | null>(null);
  const [controls, setControls] = useState(false);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [saved, setSaved] = useState(false);
  const row = useRef<Record<string, unknown> | null>(null);

  useEffect(() => { void isMinorProfile().then(setMinor); }, []);
  useEffect(() => { if (qTrigger === 'sos' && query.get('go') === '1') setAutoGo(true); }, []);
  useEffect(() => { if (minor === true && patternId === 'activacion') setPatternId('caja'); }, [minor, patternId]);

  const catalog = patternId === 'libre' ? null : BREATH_PATTERNS[patternId];
  const phases: Phase[] = patternId === 'libre' ? freePhases(free) : patternId === 'caja' ? boxPhases(boxSec) : catalog!.phases;
  const error = phasesError(phases);
  const custom = patternId === 'libre' || (patternId === 'caja' && boxSec !== 4);
  const maxMin = catalog?.maxMinutes;
  const durations = DURATIONS.filter((m) => maxMin === undefined || m <= maxMin);
  // El tope del patrón (p. ej. activación: 1 min) vale venga la duración de un chip o de la URL.
  useEffect(() => { if (maxMin !== undefined && minutes > maxMin) setMinutes(maxMin); }, [maxMin, minutes]);
  const needsAck = !!catalog?.safety;
  const night = !!catalog?.night;
  // Patrones vedados a menores: solo con perfil adulto confirmado (también si llegan por ?p=).
  const blocked = !!catalog && !catalog.minorAllowed && minor !== false;
  const canStart = !error && !blocked && (!needsAck || acked);

  const run = useBreathRun({
    haptics: prefs.haptics && hapticsSupported(),
    sound: prefs.sound,
    onFinish: (s) => { setControls(false); setSummary(s); void persist(s); },
  });
  useWakeLock(run.stage === 'countdown' || run.stage === 'running' || run.stage === 'paused');

  async function persist(s: RunSummary) {
    row.current = null;
    setSaved(false);
    if (s.activeMs < MIN_SAVE_MS) return;
    const cyclesDone = Math.max(0, s.cycles);
    const next: Record<string, unknown> = {
      id: newId(), local_date: todayLocal(), kind: 'respiracion', pattern: patternId,
      minutes: Math.max(0.5, Math.round(s.activeMs / 6000) / 10),
      duration_sec: Math.max(1, Math.round(s.activeMs / 1000)),
      cycles: cyclesDone, trigger_context: trigger, logged_at: new Date().toISOString(),
    };
    if (cyclesDone > 0 && s.cycleMs > 0) next.rate_guided = Math.round((cyclesDone / (s.cycleMs / 60000)) * 10) / 10;
    if (moodBefore) next.mood_before = moodBefore;
    if (custom) next.custom_phases = serializePhases(phases);
    row.current = next;
    await save('practice_log', next);
    setSaved(true);
    await syncNow().catch(() => undefined);
  }

  async function pickMoodAfter(v: number | null) {
    setMoodAfter(v);
    if (!row.current || v === null) return;
    row.current = { ...row.current, mood_after: v };
    await save('practice_log', row.current);
    await syncNow().catch(() => undefined);
  }

  /** Aplica una sugerencia (o el SOS) a la pantalla; con `go` empieza de inmediato. */
  function apply(s: Suggestion, go: boolean) {
    setPatternId(s.patternId);
    setMinutes(s.minutes);
    setTrigger(s.trigger);
    setAcked(false);
    if (go) setAutoGo(true);
  }
  useEffect(() => {
    if (!autoGo || run.stage !== 'idle') return;
    if (blocked && minor === null) return; // espera a saber si el perfil es adulto
    setAutoGo(false); // si no se puede empezar (aviso pendiente, menor), se descarta: no arranca solo más tarde
    if (canStart) begin();
  }, [autoGo, canStart, blocked, minor, patternId, minutes]);

  function begin() {
    if (!canStart) return;
    setSummary(null);
    setMoodAfter(null);
    setControls(false);
    run.start(phases, minutes * 60_000);
  }

  function setPref(p: Partial<typeof prefs>) {
    const next = { ...prefs, ...p };
    setPrefs(next);
    savePrefs(next);
  }

  // ─── Durante ────────────────────────────────────────────────────────────────
  if (run.stage === 'countdown' || run.stage === 'running' || run.stage === 'paused') {
    const { view } = run;
    const counting = run.stage === 'countdown';
    const hint = prefs.guide && !counting && run.stage !== 'paused' && patternId !== 'libre' ? airwayHint(patternId as CatalogPatternId, view.type) : null;
    return (
      <main class={night ? 'breath-run breath-night' : 'breath-run'}>
        <div class="breath-tap" role="button" tabIndex={0} aria-label={controls ? 'Ocultar controles' : 'Mostrar controles'}
          onClick={() => setControls((c) => !c)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setControls((c) => !c); } }}>
          <div class="breath-orb">
            <svg class="breath-ring" viewBox="0 0 100 100" aria-hidden="true">
              <circle class="breath-ring-bg" cx="50" cy="50" r="46" />
              <circle ref={run.ringRef} class="breath-ring-fg" cx="50" cy="50" r="46" />
            </svg>
            <div class="breath-circle" ref={run.circleRef} aria-hidden="true" />
          </div>
          {counting ? (
            <>
              <span class="breath-phase">Prepárate</span>
              <span class="num breath-count">{view.count}</span>
            </>
          ) : (
            <>
              <span class="breath-phase">{run.stage === 'paused' ? 'En pausa' : PHASE_TEXT[view.type]}</span>
              {hint && <span class="breath-hint">{hint}</span>}
              <span class="num breath-time">{mmss(view.secondsLeft)}</span>
            </>
          )}
        </div>
        <p class="sr" role="status">{counting ? `Empieza en ${view.count}` : run.stage === 'paused' ? 'En pausa' : PHASE_TEXT[view.type]}</p>
        {controls && (
          <div class="breath-controls" role="group" aria-label="Controles de la sesión">
            {!counting && (
              run.stage === 'paused'
                ? <button type="button" class="btn primary" onClick={run.resume}>Continuar</button>
                : <button type="button" class="btn primary" onClick={run.pause}>Pausa</button>
            )}
            <button type="button" class="btn" onClick={run.stop}>Terminar</button>
            {!counting && (
              <>
                <button type="button" class="btn" disabled={!run.canTempo(-1)} onClick={() => run.adjustTempo(-1)}>Más rápido (−0.5 s)</button>
                <button type="button" class="btn" disabled={!run.canTempo(1)} onClick={() => run.adjustTempo(1)}>Más lento (+0.5 s)</button>
                {maxMin === undefined && <button type="button" class="btn" disabled={!run.canExtend()} onClick={run.extend}>+2 min</button>}
                {prefs.sound && <button type="button" class="btn" aria-pressed={run.soundOn} onClick={run.toggleSound}>{run.soundOn ? 'Silenciar sonido' : 'Activar sonido'}</button>}
                {run.tempo !== 0 && <p class="muted breath-tempo">Ritmo {run.tempo > 0 ? '+' : '−'}{Math.abs(run.tempo) / 1000} s por fase</p>}
              </>
            )}
          </div>
        )}
      </main>
    );
  }

  // ─── Post ───────────────────────────────────────────────────────────────────
  if (run.stage === 'done' && summary) {
    const short = summary.activeMs < MIN_SAVE_MS;
    const mins = Math.round(summary.activeMs / 6000) / 10;
    const rate = summary.cycles > 0 && summary.cycleMs > 0 ? Math.round((summary.cycles / (summary.cycleMs / 60000)) * 10) / 10 : 0;
    return (
      <main class="screen-enter">
        <header class="subbar"><div class="subbar-title"><h1>Respiración</h1></div></header>
        <section class="card breath-summary" aria-label="Resumen de la sesión">
          <h2>{short ? 'Sesión muy corta' : summary.completed ? 'Sesión completada' : 'Sesión registrada'}</h2>
          {short ? <p class="muted">Menos de 30 segundos: no se guardó.</p> : (
            <>
              <dl class="breath-stats">
                <div><dt>Ciclos</dt><dd class="num">{summary.cycles}</dd></div>
                <div><dt>Minutos</dt><dd class="num">{mins}</dd></div>
                <div><dt>Ritmo guiado</dt><dd class="num">{rate} resp/min</dd></div>
              </dl>
              <h3>¿Cómo te sientes ahora?</h3>
              <MoodRow label="Cómo te sientes ahora" value={moodAfter} onPick={(v) => void pickMoodAfter(v)} />
              {moodBefore && moodAfter && <p class="status-ok" role="status">Ánimo {moodBefore} → {moodAfter}</p>}
              {saved && <p class="muted">Guardada en tu teléfono.</p>}
            </>
          )}
          <div class="row breath-actions">
            <button type="button" class="btn primary" onClick={() => { run.reset(); setMoodBefore(null); setTrigger('manual'); }}>Listo</button>
            <button type="button" class="btn" onClick={begin}>Otra vez</button>
          </div>
        </section>
      </main>
    );
  }

  // ─── Pre ────────────────────────────────────────────────────────────────────
  const groups = INTENT_ORDER.map((i) => ({ intent: i, ids: patternsByIntent(i).filter((id) => id !== 'activacion' || minor === false) }))
    .filter((g) => g.ids.length > 0);
  return (
    <main class="screen-enter">
      <header class="subbar">
        <a class="back-btn" href="/" aria-label="Volver" onClick={(e) => { e.preventDefault(); navigateBack('/'); }}>
          <IconBack size={20} />
        </a>
        <div class="subbar-title"><h1>Respiración</h1></div>
      </header>

      <section class="card breath-suggest" aria-label="Sugerido ahora">
        <h2>Sugerido ahora</h2>
        {suggestion && (
          <>
            <p>{suggestion.reason}</p>
            <p class="muted">{BREATH_PATTERNS[suggestion.patternId].label} · {durationLabel(suggestion.minutes)}</p>
            {suggestion.showSupport && <p class="muted" role="note">{CRISIS_RESOURCES_LINE}</p>}
            <div class="row breath-actions">
              <button type="button" class="btn primary" onClick={() => apply(suggestion, suggestion.trigger === 'sos')}>
                {suggestion.trigger === 'sos' ? 'Respirar 90 s ahora' : 'Usar esta sugerencia'}
              </button>
            </div>
          </>
        )}
        {(!suggestion || suggestion.trigger !== 'sos') && (
          <button type="button" class="btn breath-sos" onClick={() => apply(SOS, true)}>SOS · 90 s</button>
        )}
      </section>

      <section class="card" aria-label="Patrón de respiración">
        <h2>¿Qué necesitas?</h2>
        {groups.map((g) => (
          <div key={g.intent} class="breath-group">
            <h3>{INTENT_LABEL[g.intent]}</h3>
            <div class="chips" role="group" aria-label={INTENT_LABEL[g.intent]}>
              {g.ids.map((id) => (
                <button key={id} type="button" class={patternId === id ? 'chip on' : 'chip'} aria-pressed={patternId === id}
                  onClick={() => { setPatternId(id); setTrigger('manual'); setAcked(false); setMinutes((m) => (BREATH_PATTERNS[id].maxMinutes ? Math.min(m, BREATH_PATTERNS[id].maxMinutes!) : m)); }}>
                  {BREATH_PATTERNS[id].label}
                </button>
              ))}
            </div>
          </div>
        ))}
        <div class="breath-group">
          <h3>{INTENT_LABEL.libre}</h3>
          <div class="chips" role="group" aria-label="Libre">
            <button type="button" class={patternId === 'libre' ? 'chip on' : 'chip'} aria-pressed={patternId === 'libre'}
              onClick={() => { setPatternId('libre'); setTrigger('manual'); setAcked(false); }}>
              Modo libre
            </button>
          </div>
        </div>
        {catalog && <p class="muted">{catalog.description}</p>}
        {catalog && <p class="muted breath-airway">Entra por {catalog.airway.in === 'nariz' ? 'la nariz' : 'la boca'}, sale por {catalog.airway.out === 'nariz' ? 'la nariz' : 'la boca'}.</p>}
        {patternId === 'caja' && (
          <div class="chips" role="group" aria-label="Segundos por lado">
            {[3, 4, 5, 6].map((s) => (
              <button key={s} type="button" class={boxSec === s ? 'chip on' : 'chip'} aria-pressed={boxSec === s} onClick={() => { setBoxSec(s); setTrigger('manual'); }}>{s} s</button>
            ))}
          </div>
        )}
        {patternId === 'libre' && (
          <div class="breath-free">
            {([['inhale', 'Inhala', 2, 15], ['hold', 'Sostén lleno', 0, 20], ['exhale', 'Exhala', 2, 20], ['holdEmpty', 'Sostén vacío', 0, 20]] as const).map(([k, label, min, max]) => (
              <label key={k} class="breath-slider">
                <span>{label} {free[k]} s</span>
                <input type="range" min={min} max={max} step={0.5} value={free[k]} aria-label={label}
                  onInput={(e) => setFree({ ...free, [k]: Number((e.target as HTMLInputElement).value) })} />
              </label>
            ))}
            {error && <p class="status-warn" role="alert">Ese ritmo no es seguro: cada ciclo debe durar entre 4 y 60 s, con una inhalación y una exhalación.</p>}
            <div class="chips">
              {presets.map((p) => <button key={p.name} type="button" class="chip" onClick={() => setFree(toFree(p.phases))}>{p.name}</button>)}
              <button type="button" class="chip" disabled={!!error} onClick={() => setPresets(addPreset(phases))}>Guardar ritmo</button>
            </div>
          </div>
        )}
        {catalog?.safety && (
          <div class="breath-safety">
            <p>{catalog.safety}</p>
            <label class="breath-vibrate">
              <input type="checkbox" checked={acked} onChange={(e) => setAcked((e.target as HTMLInputElement).checked)} />
              Lo entiendo
            </label>
          </div>
        )}
      </section>

      <section class="card" aria-label="Ajustes de la sesión">
        <h2>¿Cuánto tiempo?</h2>
        <div class="chips" role="group" aria-label="Minutos de la sesión">
          {durations.map((m) => (
            <button key={m} type="button" class={minutes === m ? 'chip on' : 'chip'} aria-pressed={minutes === m} onClick={() => { setMinutes(m); setTrigger('manual'); }}>{durationLabel(m)}</button>
          ))}
        </div>
        <label class="breath-vibrate">
          <input type="checkbox" checked={prefs.sound} onChange={(e) => setPref({ sound: (e.target as HTMLInputElement).checked })} />
          Sonido suave (acorde y oleaje)
        </label>
        {hapticsSupported() && (
          <label class="breath-vibrate">
            <input type="checkbox" checked={prefs.haptics} onChange={(e) => setPref({ haptics: (e.target as HTMLInputElement).checked })} />
            Vibrar al cambiar de fase
          </label>
        )}
        <label class="breath-vibrate">
          <input type="checkbox" checked={prefs.guide} onChange={(e) => setPref({ guide: (e.target as HTMLInputElement).checked })} />
          Mostrar por dónde respirar
        </label>
        <h3>¿Cómo llegas? <span class="muted">(opcional)</span></h3>
        <MoodRow label="Cómo llegas" value={moodBefore} onPick={setMoodBefore} />
        <div class="row breath-actions">
          <button type="button" class="btn primary full" disabled={!canStart} onClick={begin}>Empezar</button>
        </div>
        <p class="muted breath-tip">Si te mareas, vuelve a tu respiración normal. Esto acompaña tu descanso; no sustituye atención médica.</p>
      </section>
    </main>
  );
}
