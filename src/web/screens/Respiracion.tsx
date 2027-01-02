import { Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { navigateBack } from '../back';
import { save } from '../db/local';
import { syncNow } from '../db/sync';
import { newId } from '../../shared/ids';
import { hourInTz, todayLocal } from '../today';
import type { AudioTrack } from '../../shared/audio-tracks';
import { getAudioEngine } from '../audio-engine';
import { NightEnd } from '../components/NightEnd';
import { playSleep, SLEEP_PROBLEM, sleepTrackOf } from '../sleep-sounds';
import { isConfirmedAdultProfile } from '../consent-gate';
import { IconBack } from '../components/Icons';
import { useWakeLock } from '../pool-shared';
import { CRISIS_RESOURCES_LINE } from '../../shared/crisis';
import { hasHolds, holdFreePattern, holdNote, swapNote, withoutHolds } from '../../shared/breath/care';
import { buildArc } from '../../shared/breath/arc';
import { BREATH_DURATIONS, parseBreathLink } from '../../shared/breath/link';
import { MOOD_LOW, SOS, isNightHour, type BreathTrigger, type Suggestion } from '../../shared/breath/recommender';
import { useBreathCare } from '../breath/use-care';
import type { PracticeHistoryRow } from '../../shared/breath/history';
import { FiveMinutesOffer } from '../breath/FiveMinutesOffer';
import { acceptFive, clearAccepted, loadProgress } from '../breath/progress-store';
import { useSuggestion } from '../breath/use-suggestion';
import {
  BREATH_PATTERNS,
  airwayHint,
  boxPhases,
  defaultMinutes,
  type BreathIntent,
  type CatalogPatternId,
  type PatternId,
} from '../../shared/breath/patterns';
import { phasesError, serializePhases, type Phase, type PhaseType } from '../../shared/breath/phases';
import { VOICE_LABEL, VOICE_MODES } from '../../shared/breath/voice';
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
import { BreathSessionView, VOICE_MISSING_NOTE } from '../breath/BreathSessionView';

const INTENT_LABEL: Record<BreathIntent, string> = {
  calmar: 'Calmar',
  dormir: 'Dormir',
  energia: 'Energía',
  enfoque: 'Enfoque',
  recuperar: 'Recuperar',
  equilibrio: 'Equilibrio',
  libre: 'Libre',
};
const CATALOG_ORDER: CatalogPatternId[] = [
  'abdominal',
  'suave',
  'suspiro',
  'labios',
  'coherente',
  'oceanica',
  'bajar',
  'activacion',
  'pausa_breve',
  'descanso_exhalar',
  'caja',
  '478',
];
const durationLabel = (m: number) => (m === 1.5 ? '90 s' : `${m} min`);
/** Una sesión más corta que esto no se guarda. */
const MIN_SAVE_MS = 30_000;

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
  trigger?: BreathTrigger;
  boxSec?: number;
};

/**
 * Respiración guiada (híbrido A1 + B1 + A2/C2 post-EGM):
 * Pre (SOS en barra, ánimo opcional, hero 1-toque, cuadrícula compacta con diagramas, ajustes en `<dialog>` e
 * historial `<details>`) → Durante (orbe multicapa, barra de fase accesible, dock de 2 filas) → Post.
 */
export function Respiracion() {
  const [link] = useState(() => parseBreathLink(typeof window === 'undefined' ? '' : window.location.search));
  const [patternId, setPatternId] = useState<PatternId>(link.patternId ?? 'coherente');
  const [boxSec, setBoxSec] = useState(4);
  const [free, setFree] = useState<Free>(FREE_DEFAULT);
  const [presetName, setPresetName] = useState('');
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [editingPresetName, setEditingPresetName] = useState('');
  const [presets, setPresets] = useState<BreathPreset[]>(() => loadPresets());
  const [trigger, setTrigger] = useState<BreathTrigger>(link.trigger);
  /** Duración elegida a mano: vale para cualquier ritmo durante la visita. */
  const [chosenMinutes, setChosenMinutes] = useState<number | null>(null);
  /** Ritmos que aceptaron 5 minutos después de esa elección: para ellos ya no vale. */
  const [chosenSkips, setChosenSkips] = useState<PatternId[]>([]);
  /** Duración que trae el enlace o la sugerencia: solo para el ritmo que venía con ella. */
  const [offeredMinutes, setOfferedMinutes] = useState<number | null>(link.minutes);
  /** Solo para arranque automático desde la URL (los clics arrancan síncronamente). */
  const [urlAutoGo, setUrlAutoGo] = useState(link.autoGo);
  /** El ritmo del enlace ya se revisó contra el perfil, o la persona eligió otro antes. */
  const [linkChecked, setLinkChecked] = useState(link.patternId === null);
  /** El ritmo del enlace se cambió por uno sin retención: se le explica. */
  const [linkSwapped, setLinkSwapped] = useState(false);
  /** Empezada desde Buenas noches o la invitación de Hoy: al terminar sigue el ritual. */
  const [ritual, setRitual] = useState(() => new URLSearchParams(location.search).get('t') === 'night');
  /** Sonido para dormir que la sesión cortó, para ofrecer reponerlo. */
  const [cut, setCut] = useState<AudioTrack | null>(null);
  const [cutProblem, setCutProblem] = useState('');
  /** Viene de sustituir 4-7-8: conserva el tema nocturno. */
  const [fromNight, setFromNight] = useState(false);
  /** Se decide al empezar: el tema no cambia a media sesión. */
  const [night, setNight] = useState(false);
  const care = useBreathCare();
  const [prefs, setPrefs] = useState(() => loadPrefs());
  const [moodBefore, setMoodBefore] = useState<number | null>(null);
  const [moodAfter, setMoodAfter] = useState<number | null>(null);
  const [acked, setAcked] = useState(false);
  /** fail-closed: `true` solo cuando `birth_date` válido indica >= 18 años. */
  const [adult, setAdult] = useState<boolean | null | 'loading'>('loading');
  const [controls, setControls] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  /** La sesión que acaba de terminar, ya guardada; null si fue muy corta. */
  const [savedRow, setSavedRow] = useState<PracticeHistoryRow | null>(null);
  /** Ritmos que la persona aceptó alargar a 5 minutos. */
  const [accepted, setAccepted] = useState(() => loadProgress().minutes);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const suggestion = useSuggestion(care, { learn: prefs.learn, refreshKey: historyRefreshKey, accepted });
  const row = useRef<Record<string, unknown> | null>(null);

  useEffect(() => {
    void isConfirmedAdultProfile().then(setAdult);
  }, []);
  const activationOff = adult !== true || care?.hideActivation !== false;
  useEffect(() => {
    if (adult !== 'loading' && care && activationOff && patternId === 'activacion') {
      setPatternId('coherente');
      setOfferedMinutes(null);
    }
  }, [adult, care, activationOff, patternId]);

  const catalog = patternId === 'libre' ? null : BREATH_PATTERNS[patternId];
  const phases: Phase[] =
    patternId === 'libre' ? freePhases(free) : patternId === 'caja' ? boxPhases(boxSec) : catalog!.phases;
  const error = phasesError(phases);
  const custom = patternId === 'libre' || (patternId === 'caja' && boxSec !== 4);
  const maxMin = catalog?.maxMinutes;
  const durations = BREATH_DURATIONS.filter((m) => maxMin === undefined || m <= maxMin);
  // El tope del patrón (p. ej. activación: 1 min) vale venga la duración de un chip o de la URL.
  const byHand = chosenSkips.includes(patternId) ? null : chosenMinutes;
  const minutes = Math.min(
    offeredMinutes ?? byHand ?? accepted[patternId] ?? defaultMinutes(patternId),
    maxMin ?? Infinity,
  );
  const holds = hasHolds(phases);
  const holdsNeedAck = holds && care !== null && care.holds !== 'libre';
  const needsAck = !!catalog?.safety || holdsNeedAck;
  // Fail-closed: `activacion` requiere edad adulta confirmada y que el perfil no la descarte.
  const blocked = patternId === 'activacion' && activationOff;
  // Sin saber qué dice el perfil no se empieza un ritmo con retención.
  const canStart = !error && !blocked && !(holds && !care) && (!needsAck || acked);

  const run = useBreathRun({
    haptics: prefs.haptics && hapticsSupported(),
    soundscape: prefs.soundscape,
    voice: prefs.voice,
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
    setSavedRow(next as PracticeHistoryRow);
    setHistoryRefreshKey((k) => k + 1);
    void syncNow().catch(() => undefined);
  }

  async function persist(s: RunSummary) {
    row.current = null;
    setSavedRow(null);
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
    const isBlocked = targetPattern === 'activacion' && activationOff;
    const needsSafety = !!targetCatalog?.safety && !overrides?.patternId && !acked;
    const holdsBlocked = hasHolds(targetPhases) && (!care || (care.holds !== 'libre' && !acked));

    if (phasesError(targetPhases) || isBlocked || needsSafety || holdsBlocked) return;
    if (overrides?.patternId) {
      setPatternId(targetPattern);
      leaveLink();
    }
    if (overrides?.boxSec !== undefined || (targetPattern === 'caja' && overrides?.patternId)) setBoxSec(targetBox);
    if (overrides?.minutes !== undefined) setOfferedMinutes(targetMin);
    if (overrides?.trigger !== undefined) setTrigger(targetTrigger);

    setNight(!!targetCatalog?.night || (fromNight && !overrides?.patternId) || isNightHour(hourInTz()));
    setSummary(null);
    setMoodAfter(null);
    setControls(false);
    setSheetOpen(false);
    // Se pregunta antes de empezar: al arrancar, la sesión apaga las pistas.
    void getAudioEngine('sleep')
      .getState()
      .then((s) => s.status === 'playing' && setCut(sleepTrackOf(s)))
      .catch(() => undefined);
    run.start(buildArc(targetPattern, targetPhases, targetMin * 60_000));
  }

  /** Desde aquí manda lo que eligió la persona, no el enlace. */
  function leaveLink() {
    setLinkChecked(true);
    setUrlAutoGo(false);
    setLinkSwapped(false);
    setFromNight(false);
    setRitual(false);
  }

  function resetMinutes() {
    // La sugerencia pudo dejar cargada la duración que se está quitando.
    if (offeredMinutes === accepted[patternId]) setOfferedMinutes(null);
    setAccepted(clearAccepted());
  }

  function choosePattern(id: PatternId) {
    setPatternId(id);
    leaveLink();
    setOfferedMinutes(null);
    setTrigger('manual');
    setAcked(false);
  }

  /** Carga una sugerencia en la pantalla previa para ajustarla sin empezar. */
  function applySuggestion(s: Suggestion) {
    setPatternId(s.patternId);
    leaveLink();
    if (s.patternId === 'caja') setBoxSec(4);
    setOfferedMinutes(s.minutes);
    setTrigger(s.trigger);
    setAcked(false);
  }

  /** Cambia a un equivalente sin retención; el origen y la duración ofrecida se conservan. */
  function swapToHoldFree() {
    setAcked(false);
    if (patternId === 'libre') {
      const next = withoutHolds(phases);
      if (next) setFree(toFree(next));
      else setPatternId('suave');
      return;
    }
    setFromNight(patternId === '478');
    setPatternId(holdFreePattern(patternId));
  }

  // El enlace se revisa una sola vez, al conocer el perfil y antes de cualquier arranque automático.
  useEffect(() => {
    if (linkChecked || !care) return;
    setLinkChecked(true);
    if (!holdsNeedAck) return;
    swapToHoldFree();
    setLinkSwapped(true);
  }, [linkChecked, care, holdsNeedAck]);

  // `go=1` vale una vez: al recargar o volver a esta dirección no debe empezar otra sesión sola.
  useEffect(() => {
    if (!link.autoGo) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('go');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }, []);

  // Solo para enlaces con `go=1` (SOS y Buenas noches). SOS no lleva retención: no espera al perfil.
  useEffect(() => {
    if (!urlAutoGo || run.stage !== 'idle') return;
    if ((blocked && adult === 'loading') || (holds && !linkChecked)) return;
    setUrlAutoGo(false);
    if (canStart) beginSession();
  }, [urlAutoGo, canStart, blocked, adult, holds, linkChecked]);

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
        notice={linkSwapped && care ? swapNote(care.holds) : null}
        controls={controls}
        maxMin={maxMin}
        onToggleControls={() => setControls((c) => !c)}
      />
    );
  }

  // ─── Post ───────────────────────────────────────────────────────────────────
  if (run.stage === 'done' && summary) {
    const short = summary.activeMs < MIN_SAVE_MS;
    if (ritual) return <NightEnd short={short} />;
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
              {savedRow && (
                <>
                  <FiveMinutesOffer
                    key={savedRow.id}
                    session={savedRow}
                    patternId={patternId}
                    label={patternId === 'caja' ? 'Caja' : (catalog?.label ?? 'este ritmo')}
                    moodAfter={moodAfter}
                    onAccept={() => {
                      setAccepted(acceptFive(patternId));
                      // Lo elegido antes a mano sigue valiendo para los demás ritmos.
                      setChosenSkips((ids) => [...ids, patternId]);
                      setOfferedMinutes(null);
                    }}
                  />
                  <p class="muted">Guardada en tu teléfono.</p>
                </>
              )}
            </>
          )}
          {cut && (
            <button
              type="button"
              class="btn full"
              onClick={() => {
                setCutProblem('');
                void playSleep(cut).then((s) => {
                  if (s.status === 'error' && s.error) setCutProblem(SLEEP_PROBLEM[s.error]);
                  else setCut(null);
                });
              }}
            >
              Volver a poner {cut.title}
            </button>
          )}
          {cut && cutProblem && (
            <p class="error" role="alert">
              {cutProblem}
            </p>
          )}
          <div class="row breath-actions">
            <button
              type="button"
              class="btn primary"
              onClick={() => {
                setCutProblem('');
                setCut(null);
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
  const visibleCatalog = CATALOG_ORDER.filter((id) => id !== 'activacion' || !activationOff);
  const withHolds = (id: CatalogPatternId) => hasHolds(BREATH_PATTERNS[id].phases);
  const catalogGroups = [
    { id: 'ritmos-sin', title: 'Sin retener el aire', ids: visibleCatalog.filter((id) => !withHolds(id)) },
    { id: 'ritmos-con', title: 'Con retención', ids: visibleCatalog.filter(withHolds) },
  ];
  const hapticsOk = hapticsSupported();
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

      <section class="card breath-arrive" aria-label="Cómo llegas">
        <h2>
          ¿Cómo llegas? <span class="muted">opcional</span>
        </h2>
        <MoodRow label="Tu ánimo ahora" value={moodBefore} onPick={setMoodBefore} />
        {showMoodCrisis && (
          <p class="muted breath-crisis" role="note">
            {CRISIS_RESOURCES_LINE}
          </p>
        )}
      </section>

      <p class="breath-care-note" role="note">
        Respira suave, sin llenar al máximo. Si te mareas, vuelve a tu ritmo normal.
      </p>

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
                Ajustar
              </button>
            )}
          </div>
        </section>
      )}

      <section class="card" aria-label="Patrón de respiración">
        <h2>Elige un ritmo</h2>
        {catalogGroups.map((g) => (
          <Fragment key={g.id}>
            <h3 class="breath-group-title" id={g.id}>
              {g.title}
            </h3>
            <div class="breath-grid" role="group" aria-labelledby={g.id}>
              {g.ids.map((id) => {
                const p = BREATH_PATTERNS[id];
                const selected = patternId === id;
                const displayPhases = id === 'caja' ? boxPhases(selected ? boxSec : 4) : p.phases;
                return (
                  <button
                    key={id}
                    type="button"
                    class={selected ? 'breath-pattern-card on' : 'breath-pattern-card'}
                    aria-pressed={selected}
                    onClick={() => choosePattern(id)}
                  >
                    <span class="breath-pattern-head">
                      <span class="breath-pattern-name">{p.label}</span>
                      <span class="breath-intent-badge">{INTENT_LABEL[p.intent]}</span>
                    </span>
                    <RhythmDiagram phases={displayPhases} compact />
                  </button>
                );
              })}
            </div>
          </Fragment>
        ))}
        <h3 class="breath-group-title" id="ritmos-libre">
          A tu medida
        </h3>
        <div class="breath-grid" role="group" aria-labelledby="ritmos-libre">
          <button
            type="button"
            class={patternId === 'libre' ? 'breath-pattern-card on' : 'breath-pattern-card'}
            aria-pressed={patternId === 'libre'}
            onClick={() => choosePattern('libre')}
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
                  setAcked(false);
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
                  onInput={(e) => {
                    setFree({ ...free, [k]: Number((e.target as HTMLInputElement).value) });
                    setAcked(false);
                  }}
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
                            setAcked(false);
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

        {linkSwapped && care && (
          <p class="breath-care-note" role="note">
            {swapNote(care.holds)}
          </p>
        )}
        {holds && care?.holds === 'libre' && (
          <p class="breath-care-note" role="note">
            {holdNote('libre')}
          </p>
        )}
        {holdsNeedAck && care && (
          <div class="breath-safety">
            <p>{holdNote(care.holds)}</p>
            <button type="button" class="btn" onClick={swapToHoldFree}>
              Usar un ritmo sin retención
            </button>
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
                setChosenMinutes(m);
                setChosenSkips([]);
                setOfferedMinutes(null);
              }}
            >
              {durationLabel(m)}
            </button>
          ))}
        </div>
        <h3 class="breath-voice-title">Voz</h3>
        <div class="chips" role="group" aria-label="Voz">
          {VOICE_MODES.map((m) => (
            <button
              key={m}
              type="button"
              class={prefs.voice === m ? 'chip on' : 'chip'}
              aria-pressed={prefs.voice === m}
              onClick={() => setPref({ voice: m })}
            >
              {VOICE_LABEL[m]}
            </button>
          ))}
        </div>
        {prefs.voice !== 'no' && run.voiceMissing && <p class="muted breath-voice-note">{VOICE_MISSING_NOTE}</p>}
        <div class="breath-settings-row">
          <p class="muted breath-settings-summary">
            {SOUNDSCAPE_LABEL[prefs.soundscape]}
            {hapticsOk && prefs.haptics ? ' · Vibrar' : ''}
            {prefs.guide ? ' · Guía' : ''}
          </p>
          <button type="button" class="btn" onClick={() => setSheetOpen(true)}>
            Ajustes
          </button>
        </div>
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

      {adult === true && care && (
        <a class="card intense-link" href="/respiracion/intensas">
          <strong>Prácticas intensas</strong> <span class="muted">Solo adultos, con riesgos</span>
        </a>
      )}

      <BreathSettingsSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        prefs={prefs}
        onPrefChange={setPref}
        hapticsAvailable={hapticsOk}
        onResetMinutes={Object.keys(accepted).length > 0 ? resetMinutes : null}
      />
    </main>
  );
}
