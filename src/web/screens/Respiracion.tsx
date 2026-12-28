import { useEffect, useRef, useState } from 'preact/hooks';
import { navigateBack } from '../back';
import { save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { todayLocal } from '../today';
import { isConfirmedAdultProfile } from '../consent-gate';
import { MOODS } from '../components/MoodPicker';
import { IconBack } from '../components/Icons';
import { useWakeLock } from '../pool-shared';
import { CRISIS_RESOURCES_LINE } from '../../shared/crisis';
import { MOOD_LOW, SOS, type Suggestion } from '../../shared/breath/recommender';
import { useBreathCare } from '../breath/use-care';
import { useSuggestion } from '../breath/use-suggestion';
import {
  BREATH_PATTERNS,
  PATTERN_IDS,
  airwayHint,
  boxPhases,
  type BreathIntent,
  type CatalogPatternId,
  type PatternId,
} from '../../shared/breath/patterns';
import { phasesError, serializePhases, type Phase, type PhaseType } from '../../shared/breath/phases';
import { SOUNDSCAPE_LABEL } from '../../shared/breath/sound';
import { hapticsSupported } from '../breath/haptics';
import {
  MAX_PRESETS,
  MAX_PRESET_NAME,
  addPreset,
  deletePreset,
  loadPresets,
  loadPrefs,
  renamePreset,
  savePrefs,
  type BreathPreset,
} from '../breath/presets';
import { useBreathRun, type RunSummary } from '../breath/use-run';
import { RhythmDiagram } from '../breath/RhythmDiagram';
import { BreathHistoryCard } from '../breath/BreathHistoryCard';
import { BreathSettingsSheet, MoodRow } from '../breath/BreathSettingsSheet';
import { BreathSessionView } from '../breath/BreathSessionView';

const INTENT_LABEL: Record<BreathIntent, string> = {
  calmar: 'Calmar',
  dormir: 'Dormir',
  energia: 'Energía',
  enfoque: 'Enfoque',
  recuperar: 'Recuperar',
  equilibrio: 'Equilibrio',
  libre: 'Libre',
};
const CATALOG_ORDER: CatalogPatternId[] = ['suave', 'suspiro', 'caja', '478', 'coherente', 'bajar', 'activacion'];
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
  return {
    inhale: ms('inhale'),
    hold: phases[1]?.type === 'hold' ? phases[1].ms / 1000 : 0,
    exhale: ms('exhale'),
    holdEmpty:
      phases[phases.length - 1]?.type === 'hold' && phases.length > 2 && phases[phases.length - 2]?.type === 'exhale'
        ? phases[phases.length - 1].ms / 1000
        : 0,
  };
}

type StartOverrides = {
  patternId?: PatternId;
  minutes?: number;
  trigger?: Trigger;
  boxSec?: number;
};

/**
 * Respiración guiada (híbrido A1 + B1 + A2/C2 post-EGM):
 * Pre (SOS en barra, hero 1-toque, cuadrícula compacta con diagramas, ajustes en `<dialog>` e
 * historial `<details>`) → Durante (orbe multicapa, barra de fase accesible, dock de 2 filas) → Post.
 */
export function Respiracion() {
  const query = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const qPattern = query.get('p') as PatternId | null;
  const qTrigger = query.get('t') as Trigger | null;
  const qMinutes = Number(query.get('m'));

  const [patternId, setPatternId] = useState<PatternId>(
    qPattern && PATTERN_IDS.includes(qPattern) && qPattern !== 'libre' ? qPattern : 'caja',
  );
  const [boxSec, setBoxSec] = useState(4);
  const [free, setFree] = useState<Free>(FREE_DEFAULT);
  const [presetName, setPresetName] = useState('');
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [editingPresetName, setEditingPresetName] = useState('');
  const [presets, setPresets] = useState<BreathPreset[]>(() => loadPresets());
  const [trigger, setTrigger] = useState<Trigger>(qTrigger && TRIGGERS.includes(qTrigger) ? qTrigger : 'manual');
  const [minutes, setMinutes] = useState(DURATIONS.includes(qMinutes) ? qMinutes : 1);
  /** Solo para arranque automático desde URL `?t=sos&go=1` (los clics arrancan síncronamente). */
  const [urlAutoGo, setUrlAutoGo] = useState(qTrigger === 'sos' && query.get('go') === '1');
  const care = useBreathCare();
  const suggestion = useSuggestion(care);
  const [prefs, setPrefs] = useState(() => loadPrefs());
  const [moodBefore, setMoodBefore] = useState<number | null>(null);
  const [moodAfter, setMoodAfter] = useState<number | null>(null);
  const [acked, setAcked] = useState(false);
  /** fail-closed: `true` solo cuando `birth_date` válido indica >= 18 años. */
  const [adult, setAdult] = useState<boolean | null | 'loading'>('loading');
  const [controls, setControls] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [saved, setSaved] = useState(false);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const row = useRef<Record<string, unknown> | null>(null);

  useEffect(() => {
    void isConfirmedAdultProfile().then(setAdult);
  }, []);
  useEffect(() => {
    if (adult !== 'loading' && adult !== true && patternId === 'activacion') {
      setPatternId('caja');
    }
  }, [adult, patternId]);

  const catalog = patternId === 'libre' ? null : BREATH_PATTERNS[patternId];
  const phases: Phase[] =
    patternId === 'libre' ? freePhases(free) : patternId === 'caja' ? boxPhases(boxSec) : catalog!.phases;
  const error = phasesError(phases);
  const custom = patternId === 'libre' || (patternId === 'caja' && boxSec !== 4);
  const maxMin = catalog?.maxMinutes;
  const durations = DURATIONS.filter((m) => maxMin === undefined || m <= maxMin);
  // El tope del patrón (p. ej. activación: 1 min) vale venga la duración de un chip o de la URL.
  useEffect(() => {
    if (maxMin !== undefined && minutes > maxMin) setMinutes(maxMin);
  }, [maxMin, minutes]);
  const needsAck = !!catalog?.safety;
  const night = !!catalog?.night;
  // Fail-closed: `activacion` requiere edad adulta confirmada (`adult === true`).
  const blocked = !!catalog && !catalog.minorAllowed && adult !== true;
  const canStart = !error && !blocked && (!needsAck || acked);

  const run = useBreathRun({
    haptics: prefs.haptics && hapticsSupported(),
    soundscape: prefs.soundscape,
    onFinish: (s) => {
      setControls(false);
      setSummary(s);
      void persist(s);
    },
    onAutoPause: () => setControls(true),
  });
  useWakeLock(run.stage === 'countdown' || run.stage === 'running' || run.stage === 'paused');

  async function commitPracticeRow(next: Record<string, unknown>) {
    row.current = next;
    await save('practice_log', next);
    setHistoryRefreshKey((k) => k + 1);
    void syncNow().catch(() => undefined);
  }

  async function persist(s: RunSummary) {
    row.current = null;
    setSaved(false);
    if (s.activeMs < MIN_SAVE_MS) return;
    const cyclesDone = Math.max(0, s.cycles);
    const next: Record<string, unknown> = {
      id: newId(),
      local_date: todayLocal(),
      kind: 'respiracion',
      pattern: patternId,
      minutes: Math.max(0.5, Math.round(s.activeMs / 6000) / 10),
      duration_sec: Math.max(1, Math.round(s.activeMs / 1000)),
      cycles: cyclesDone,
      trigger_context: trigger,
      logged_at: new Date().toISOString(),
    };
    if (cyclesDone > 0 && s.cycleMs > 0) {
      next.rate_guided = Math.round((cyclesDone / (s.cycleMs / 60000)) * 10) / 10;
    }
    if (moodBefore) next.mood_before = moodBefore;
    if (custom) next.custom_phases = serializePhases(phases);
    await commitPracticeRow(next);
    setSaved(true);
  }

  async function pickMoodAfter(v: number | null) {
    setMoodAfter(v);
    if (!row.current || v === null) return;
    await commitPracticeRow({ ...row.current, mood_after: v });
  }

  /**
   * Arranca la sesión síncronamente dentro del gesto `onClick` (evita perder el desbloqueo de
   * Web Audio en iOS/WebView por rebotar en `useEffect`).
   */
  function beginSession(overrides?: StartOverrides) {
    const targetPattern = overrides?.patternId ?? patternId;
    const targetCatalog = targetPattern === 'libre' ? null : BREATH_PATTERNS[targetPattern];
    const targetBox = overrides?.boxSec ?? (targetPattern === 'caja' && overrides?.patternId ? 4 : boxSec);
    const targetPhases: Phase[] =
      targetPattern === 'libre'
        ? freePhases(free)
        : targetPattern === 'caja'
          ? boxPhases(targetBox)
          : targetCatalog!.phases;
    const rawMin = overrides?.minutes ?? minutes;
    const targetMin = targetCatalog?.maxMinutes ? Math.min(rawMin, targetCatalog.maxMinutes) : rawMin;
    const targetTrigger = overrides?.trigger ?? trigger;
    const isBlocked = !!targetCatalog && !targetCatalog.minorAllowed && adult !== true;
    const needsSafety = !!targetCatalog?.safety && !overrides?.patternId && !acked;

    if (phasesError(targetPhases) || isBlocked || needsSafety) return;
    if (overrides?.patternId) setPatternId(targetPattern);
    if (overrides?.boxSec !== undefined || (targetPattern === 'caja' && overrides?.patternId)) setBoxSec(targetBox);
    if (overrides?.minutes !== undefined) setMinutes(targetMin);
    if (overrides?.trigger !== undefined) setTrigger(targetTrigger);

    setSummary(null);
    setMoodAfter(null);
    setControls(false);
    setSheetOpen(false);
    run.start(targetPhases, targetMin * 60_000);
  }

  /** Carga una sugerencia en la pantalla previa para ajustarla sin empezar. */
  function applySuggestion(s: Suggestion) {
    setPatternId(s.patternId);
    if (s.patternId === 'caja') setBoxSec(4);
    setMinutes(s.minutes);
    setTrigger(s.trigger);
    setAcked(false);
  }

  // Solo para deep link `?p=suspiro&t=sos&m=1.5&go=1`.
  useEffect(() => {
    if (!urlAutoGo || run.stage !== 'idle') return;
    if (blocked && adult === 'loading') return;
    setUrlAutoGo(false);
    if (canStart) beginSession();
  }, [urlAutoGo, canStart, blocked, adult]);

  function setPref(p: Partial<typeof prefs>) {
    const nextSoundscape = p.soundscape ?? prefs.soundscape;
    const next = { ...prefs, ...p, soundscape: nextSoundscape, sound: nextSoundscape !== 'silencio' };
    setPrefs(next);
    savePrefs(next);
  }

  function handleSavePreset() {
    if (error || presets.length >= MAX_PRESETS) return;
    setPresets(addPreset(phases, presetName));
    setPresetName('');
  }

  function handleConfirmRename(id: string) {
    setPresets(renamePreset(id, editingPresetName));
    setEditingPresetId(null);
    setEditingPresetName('');
  }

  function handleDeletePreset(id: string) {
    setPresets(deletePreset(id));
    if (editingPresetId === id) {
      setEditingPresetId(null);
      setEditingPresetName('');
    }
  }

  // ─── Durante ────────────────────────────────────────────────────────────────
  if (run.stage === 'countdown' || run.stage === 'running' || run.stage === 'paused') {
    const hint =
      prefs.guide && run.stage !== 'countdown' && run.stage !== 'paused' && patternId !== 'libre'
        ? airwayHint(patternId as CatalogPatternId, run.view.type)
        : null;
    const patternLabel =
      patternId === 'libre'
        ? 'Modo libre'
        : patternId === 'caja' && boxSec !== 4
          ? `Caja ${boxSec}-${boxSec}-${boxSec}-${boxSec}`
          : catalog!.label;

    return (
      <BreathSessionView
        run={run}
        night={night}
        patternLabel={patternLabel}
        airwayHintText={hint}
        controls={controls}
        maxMin={maxMin}
        onToggleControls={() => setControls((c) => !c)}
      />
    );
  }

  // ─── Post ───────────────────────────────────────────────────────────────────
  if (run.stage === 'done' && summary) {
    const short = summary.activeMs < MIN_SAVE_MS;
    const mins = Math.round(summary.activeMs / 6000) / 10;
    const rate =
      summary.cycles > 0 && summary.cycleMs > 0
        ? Math.round((summary.cycles / (summary.cycleMs / 60000)) * 10) / 10
        : 0;
    return (
      <main class="screen-enter">
        <header class="subbar">
          <div class="subbar-title">
            <h1>Respiración</h1>
          </div>
        </header>
        <section class="card breath-summary" aria-label="Resumen de la sesión">
          <h2>{short ? 'Sesión muy corta' : summary.completed ? 'Sesión completada' : 'Sesión registrada'}</h2>
          {short ? (
            <p class="muted">Menos de 30 segundos: no se guardó.</p>
          ) : (
            <>
              <dl class="breath-stats">
                <div>
                  <dt>Ciclos</dt>
                  <dd class="num">{summary.cycles}</dd>
                </div>
                <div>
                  <dt>Minutos</dt>
                  <dd class="num">{mins}</dd>
                </div>
                <div>
                  <dt>Ritmo guiado</dt>
                  <dd class="num">{rate} resp/min</dd>
                </div>
              </dl>
              <h3>¿Cómo te sientes ahora?</h3>
              <MoodRow label="Cómo te sientes ahora" value={moodAfter} onPick={(v) => void pickMoodAfter(v)} />
              {moodBefore && moodAfter && (
                <p class="status-ok" role="status">
                  Ánimo {moodBefore} → {moodAfter}
                </p>
              )}
              {saved && <p class="muted">Guardada en tu teléfono.</p>}
            </>
          )}
          <div class="row breath-actions">
            <button
              type="button"
              class="btn primary"
              onClick={() => {
                run.reset();
                setMoodBefore(null);
                setTrigger('manual');
              }}
            >
              Listo
            </button>
            <button
              type="button"
              class="btn"
              onClick={() => {
                // Reinicia ánimo inicial y origen para no duplicar estrés/SOS en la repetición.
                setMoodBefore(null);
                setTrigger('manual');
                beginSession({ trigger: 'manual' });
              }}
            >
              Otra vez
            </button>
          </div>
        </section>
      </main>
    );
  }

  // ─── Pre ────────────────────────────────────────────────────────────────────
  const visibleCatalog = CATALOG_ORDER.filter((id) => id !== 'activacion' || adult === true);
  const hapticsOk = hapticsSupported();
  const moodEmoji = moodBefore ? MOODS.find((m) => m.value === moodBefore)?.emoji : null;
  const heroIsSos = suggestion?.trigger === 'sos';
  const showMoodCrisis = moodBefore !== null && moodBefore <= MOOD_LOW && !suggestion?.showSupport;
  const presetsFull = presets.length >= MAX_PRESETS;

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
          <h1>Respiración</h1>
        </div>
        {!heroIsSos && (
          <button
            type="button"
            class="btn breath-sos-pill"
            onClick={() => beginSession({ patternId: SOS.patternId, minutes: SOS.minutes, trigger: SOS.trigger })}
          >
            SOS · 90 s
          </button>
        )}
      </header>

      {suggestion && (
        <section class="card breath-hero" aria-label="Sugerido ahora">
          <div class="breath-hero-head">
            <h2>Sugerido ahora</h2>
            <span class="muted num">
              {BREATH_PATTERNS[suggestion.patternId].label} · {durationLabel(suggestion.minutes)}
            </span>
          </div>
          <p>{suggestion.reason}</p>
          <RhythmDiagram phases={BREATH_PATTERNS[suggestion.patternId].phases} compact />
          {suggestion.showSupport && (
            <p class="muted breath-crisis" role="note">
              {CRISIS_RESOURCES_LINE}
            </p>
          )}
          <div class="row breath-actions">
            <button
              type="button"
              class="btn primary"
              onClick={() =>
                beginSession({
                  patternId: suggestion.patternId,
                  minutes: suggestion.minutes,
                  trigger: suggestion.trigger,
                })
              }
            >
              {heroIsSos ? 'Respirar 90 s ahora' : 'Empezar ahora'}
            </button>
            {!heroIsSos && (
              <button type="button" class="btn" onClick={() => applySuggestion(suggestion)}>
                Usar esta sugerencia
              </button>
            )}
          </div>
        </section>
      )}

      <section class="card" aria-label="Patrón de respiración">
        <h2>Elige un ritmo</h2>
        <div class="breath-grid" role="group" aria-label="Protocolos de respiración">
          {visibleCatalog.map((id) => {
            const p = BREATH_PATTERNS[id];
            const selected = patternId === id;
            const displayPhases = id === 'caja' ? boxPhases(selected ? boxSec : 4) : p.phases;
            return (
              <button
                key={id}
                type="button"
                class={selected ? 'breath-pattern-card on' : 'breath-pattern-card'}
                aria-pressed={selected}
                onClick={() => {
                  setPatternId(id);
                  setTrigger('manual');
                  setAcked(false);
                  if (p.maxMinutes) setMinutes((m) => Math.min(m, p.maxMinutes!));
                }}
              >
                <span class="breath-pattern-head">
                  <span class="breath-pattern-name">{p.label}</span>
                  <span class="breath-intent-badge">{INTENT_LABEL[p.intent]}</span>
                </span>
                <RhythmDiagram phases={displayPhases} compact />
              </button>
            );
          })}
          <button
            type="button"
            class={patternId === 'libre' ? 'breath-pattern-card on' : 'breath-pattern-card'}
            aria-pressed={patternId === 'libre'}
            onClick={() => {
              setPatternId('libre');
              setTrigger('manual');
              setAcked(false);
            }}
          >
            <span class="breath-pattern-head">
              <span class="breath-pattern-name">Modo libre</span>
              <span class="breath-intent-badge">{INTENT_LABEL.libre}</span>
            </span>
            <RhythmDiagram phases={freePhases(free)} compact />
          </button>
        </div>

        {catalog && (
          <div class="breath-detail">
            <p class="muted">{catalog.description}</p>
            <p class="muted breath-airway">
              Entra por {catalog.airway.in === 'nariz' ? 'la nariz' : 'la boca'}, sale por{' '}
              {catalog.airway.out === 'nariz' ? 'la nariz' : 'la boca'}.
            </p>
          </div>
        )}

        {patternId === 'caja' && (
          <div class="chips breath-box-sec" role="group" aria-label="Segundos por lado">
            {[3, 4, 5, 6].map((s) => (
              <button
                key={s}
                type="button"
                class={boxSec === s ? 'chip on' : 'chip'}
                aria-pressed={boxSec === s}
                onClick={() => {
                  setBoxSec(s);
                  setTrigger('manual');
                }}
              >
                {s} s
              </button>
            ))}
          </div>
        )}

        {patternId === 'libre' && (
          <div class="breath-free">
            <RhythmDiagram phases={phases} />
            {(
              [
                ['inhale', 'Inhala', 2, 15],
                ['hold', 'Sostén lleno', 0, 20],
                ['exhale', 'Exhala', 2, 20],
                ['holdEmpty', 'Sostén vacío', 0, 20],
              ] as const
            ).map(([k, label, min, max]) => (
              <label key={k} class="breath-slider">
                <span>
                  {label} <span class="num">{free[k]} s</span>
                </span>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={0.5}
                  value={free[k]}
                  aria-label={label}
                  onInput={(e) => setFree({ ...free, [k]: Number((e.target as HTMLInputElement).value) })}
                />
              </label>
            ))}
            {error && (
              <p class="status-warn" role="alert">
                Ese ritmo no es seguro: cada ciclo debe durar entre 4 y 60 s, con una inhalación y una exhalación.
              </p>
            )}
            <div class="breath-preset-save">
              <input
                type="text"
                class="breath-preset-input"
                maxLength={MAX_PRESET_NAME}
                value={presetName}
                placeholder="Nombre del ritmo (opcional)"
                aria-label="Nombre del ritmo"
                onInput={(e) => setPresetName((e.target as HTMLInputElement).value)}
              />
              <button type="button" class="btn" disabled={!!error || presetsFull} onClick={handleSavePreset}>
                Guardar ritmo
              </button>
            </div>
            {presetsFull && (
              <p class="muted breath-preset-note">6/6 guardados — borra o renombra uno para guardar otro.</p>
            )}
            {presets.length > 0 && (
              <ul class="breath-preset-list" aria-label="Ritmos guardados">
                {presets.map((p) => (
                  <li key={p.id} class="breath-preset-item">
                    {editingPresetId === p.id ? (
                      <div class="breath-preset-edit">
                        <input
                          type="text"
                          class="breath-preset-input"
                          maxLength={MAX_PRESET_NAME}
                          value={editingPresetName}
                          aria-label={`Nuevo nombre para ${p.name}`}
                          onInput={(e) => setEditingPresetName((e.target as HTMLInputElement).value)}
                        />
                        <button type="button" class="chip on" onClick={() => handleConfirmRename(p.id)}>
                          Guardar
                        </button>
                        <button type="button" class="chip" onClick={() => setEditingPresetId(null)}>
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          class="chip breath-preset-use"
                          onClick={() => {
                            setFree(toFree(p.phases));
                            setTrigger('manual');
                          }}
                        >
                          {p.name}
                        </button>
                        <div class="breath-preset-actions">
                          <button
                            type="button"
                            class="chip"
                            aria-label={`Renombrar ${p.name}`}
                            onClick={() => {
                              setEditingPresetId(p.id);
                              setEditingPresetName(p.name);
                            }}
                          >
                            Renombrar
                          </button>
                          <button
                            type="button"
                            class="chip"
                            aria-label={`Borrar ${p.name}`}
                            onClick={() => handleDeletePreset(p.id)}
                          >
                            Borrar
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <p class="muted breath-preset-note">Guardados en este teléfono.</p>
          </div>
        )}

        {catalog?.safety && (
          <div class="breath-safety">
            <p>{catalog.safety}</p>
            <label class="breath-vibrate">
              <input
                type="checkbox"
                checked={acked}
                onChange={(e) => setAcked((e.target as HTMLInputElement).checked)}
              />
              Lo entiendo
            </label>
          </div>
        )}
      </section>

      <section class="card breath-cta-card" aria-label="Ajustes de la sesión">
        <h2>¿Cuánto tiempo?</h2>
        <div class="chips" role="group" aria-label="Minutos de la sesión">
          {durations.map((m) => (
            <button
              key={m}
              type="button"
              class={minutes === m ? 'chip on' : 'chip'}
              aria-pressed={minutes === m}
              onClick={() => {
                setMinutes(m);
                setTrigger('manual');
              }}
            >
              {durationLabel(m)}
            </button>
          ))}
        </div>
        <div class="breath-settings-row">
          <p class="muted breath-settings-summary">
            {SOUNDSCAPE_LABEL[prefs.soundscape]}
            {hapticsOk && prefs.haptics ? ' · Vibrar' : ''}
            {prefs.guide ? ' · Guía' : ''}
            {moodEmoji ? ` · ${moodEmoji}` : ''}
          </p>
          <button type="button" class="btn" onClick={() => setSheetOpen(true)}>
            Ajustes y ánimo
          </button>
        </div>
        {showMoodCrisis && (
          <p class="muted breath-crisis" role="note">
            {CRISIS_RESOURCES_LINE}
          </p>
        )}
        <div class="row breath-actions">
          <button type="button" class="btn primary full" disabled={!canStart} onClick={() => beginSession()}>
            Empezar
          </button>
        </div>
        <p class="muted breath-tip">
          Si te mareas, vuelve a tu respiración normal. Esto acompaña tu descanso; no sustituye atención médica.
        </p>
      </section>

      <BreathHistoryCard refreshKey={historyRefreshKey} />

      <BreathSettingsSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        prefs={prefs}
        onPrefChange={setPref}
        moodBefore={moodBefore}
        onMoodBefore={setMoodBefore}
        hapticsAvailable={hapticsOk}
      />
    </main>
  );
}
