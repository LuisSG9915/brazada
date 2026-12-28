import { useState } from 'preact/hooks';
import { navigateBack } from '../back';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { queryDate, todayLocal } from '../today';
import { getMascotName } from '../mascot-name';
import { Mascot } from './Mascot';
import { MOODS } from './MoodPicker';
import { IconBack } from './Icons';
import { NO_PAIN, PAIN_REGIONS, painLabel } from '../../shared/pain';
import { PAIN_BACK_ZONES, PAIN_FRONT_ZONES, PainAnatomySvg } from './BodyAnatomySvg';
import { checkinSummary, setCheckinResult } from '../checkin-result';

type Option = { value: number; emoji: string; label: string };
type Question = { key: 'sleep' | 'energy' | 'pain'; title: string; options: Option[] };

/**
 * Valores en la escala Hooper (1 = muy bien, 7 = muy mal), para que `hooper` y la
 * preparación del día sigan funcionando sin las 4 preguntas largas.
 */
const QUESTIONS: Question[] = [
  {
    key: 'sleep',
    title: '¿Cómo dormiste?',
    options: [
      { value: 6, emoji: '😴', label: 'Mal' },
      { value: 4, emoji: '🙂', label: 'Regular' },
      { value: 2, emoji: '😄', label: 'Bien' },
    ],
  },
  {
    key: 'energy',
    title: '¿Y tu energía?',
    options: [
      { value: 6, emoji: '🪫', label: 'Baja' },
      { value: 4, emoji: '🙂', label: 'Normal' },
      { value: 2, emoji: '⚡', label: 'Alta' },
    ],
  },
  {
    key: 'pain',
    title: '¿Algún dolor o molestia?',
    options: [
      { value: 2, emoji: '👍', label: 'No' },
      { value: 5, emoji: '🤕', label: 'Sí' },
    ],
  },
];
const PAIN_YES = 5;
// El lado importa (sobre todo en nadadores): cada zona con lado va por separado.
/** «Otro» solo se ofrece en el check-in detallado. */
const PAIN_ZONES = PAIN_REGIONS.filter((r) => r !== 'otro').map((r) => ({
  id: r,
  region: r,
  label: painLabel(r, true),
}));
type PainIntensity = 'leve' | 'medio' | 'fuerte';
/** «Fuerte» es lo más alto que se puede marcar aquí: guarda el nivel que manda a descansar. */
const INTENSITY_CONFIG: Record<PainIntensity, { label: string; level: number; soreness: number }> = {
  leve: { label: 'Leve', level: 3, soreness: 4 },
  medio: { label: 'Medio', level: 5, soreness: 5 },
  fuerte: { label: 'Fuerte', level: 7, soreness: 6 },
};
/** El estrés no se pregunta en el modo rápido: se guarda en el punto medio de la escala. */
const NEUTRAL_STRESS = 4;
const INT_STAGE_KEYS = ['deep_min', 'rem_min', 'light_min', 'awake_min', 'awakenings'] as const;
const roundOptInt = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : v);

export function CheckInRapido({ onDone, onMore }: { onDone: () => void; onMore: () => void }) {
  const [answers, setAnswers] = useState<Partial<Record<Question['key'], number>>>({});
  /** Opcional: no cuenta como pregunta ni frena el guardado. Sin tocar, se conserva el ánimo que ya hubiera. */
  const [mood, setMood] = useState<number | null>(null);
  const [selectedZones, setSelectedZones] = useState<string[]>([]);
  const [bodySide, setBodySide] = useState<'front' | 'back'>('front');
  const [intensity, setIntensity] = useState<PainIntensity>('leve');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const answered = Object.keys(answers).length;
  const hasPain = answers.pain === PAIN_YES;
  const canSavePain = answers.sleep != null && answers.energy != null && hasPain;
  const d = queryDate();
  const backHref = d ? `/?date=${d}` : '/';

  async function persist(
    sleep: number,
    energy: number,
    soreness: number,
    painRegions: string | null,
    zones: string[] = [],
  ) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await store(sleep, energy, soreness, painRegions);
    } catch {
      setSaving(false);
      setError('No se pudo guardar en este teléfono. Inténtalo de nuevo.');
      return;
    }
    setCheckinResult(checkinSummary({ sleep, energy, pain: soreness >= 4, painZones: zones }));
    void syncNow().catch(() => undefined);
    onDone();
  }

  async function store(sleep: number, energy: number, soreness: number, painRegions: string | null) {
    const date = d ?? todayLocal();
    const existing = (await localDb.table('wellness').get(date)) as Record<string, unknown> | undefined;
    const prev = existing && !existing.deleted_at ? existing : undefined;
    const stages: Record<string, unknown> = {};
    for (const k of INT_STAGE_KEYS) {
      if (prev?.[k] !== undefined) stages[k] = roundOptInt(prev[k]);
    }
    if (prev?.sleep_stages !== undefined) stages.sleep_stages = prev.sleep_stages;
    await save('wellness', {
      local_date: date,
      sleep_quality: sleep,
      fatigue: energy,
      // Si ya lo contestó en el check-in detallado, no se cambia.
      stress: prev?.stress ?? NEUTRAL_STRESS,
      soreness,
      sleep_h: prev?.sleep_h ?? null,
      bed_time: prev?.bed_time ?? null,
      wake_time: prev?.wake_time ?? null,
      resting_hr: roundOptInt(prev?.resting_hr) ?? null,
      hrv_ms: prev?.hrv_ms ?? null,
      ...stages,
      pain_regions: painRegions,
      source: 'manual',
      ...(mood != null ? { mood } : {}),
    });
  }

  async function pick(key: Question['key'], value: number) {
    if (saving) return;
    const next = { ...answers, [key]: value };
    setAnswers(next);
    if (key === 'pain' && value !== PAIN_YES) {
      setSelectedZones([]);
      setIntensity('leve');
    }
    if (next.sleep == null || next.energy == null || next.pain == null) return;
    if (next.pain === PAIN_YES) return;
    await persist(next.sleep, next.energy, next.pain, NO_PAIN);
  }

  function toggleZone(zoneId: string) {
    if (saving) return;
    setSelectedZones((cur) => (cur.includes(zoneId) ? cur.filter((z) => z !== zoneId) : [...cur, zoneId]));
  }

  async function savePain() {
    if (!canSavePain || saving) return;
    const cfg = INTENSITY_CONFIG[intensity];
    const entries: { region: string; level: number }[] = PAIN_ZONES.filter((z) => selectedZones.includes(z.id)).map(
      (z) => ({
        region: z.region,
        level: cfg.level,
      }),
    );
    // Un dolor fuerte sin zona también manda a descansar: se guarda como «otro» para que no se pierda.
    if (!entries.length && intensity === 'fuerte') entries.push({ region: 'otro', level: cfg.level });
    const painRegions = entries.length ? JSON.stringify(entries) : null;
    await persist(
      answers.sleep!,
      answers.energy!,
      cfg.soreness,
      painRegions,
      PAIN_ZONES.filter((z) => selectedZones.includes(z.id)).map((z) => z.label),
    );
  }

  return (
    <main class="screen-enter checkin-quick">
      <header class="subbar">
        <a
          class="back-btn"
          href={backHref}
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            navigateBack(backHref);
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Check-in</h1>
        </div>
      </header>
      <div class="hero-top">
        <div class="checkin-halo" data-mood={String(mood ?? 0)}>
          <Mascot
            mood={
              saving
                ? 'happy'
                : mood === 1
                  ? 'sleepy'
                  : mood === 2
                    ? 'rest'
                    : mood === 3
                      ? 'swim'
                      : mood === 4
                        ? 'happy'
                        : mood === 5
                          ? 'celebrating'
                          : 'swim'
            }
            name={getMascotName()}
          />
        </div>
        <p class="mascot-bubble">
          {saving ? '¡Listo! Guardando…' : hasPain ? 'Indica dónde duele y guarda.' : 'Unos toques y listo.'}
        </p>
      </div>
      <div
        class="quick-steps"
        role="progressbar"
        aria-label="Preguntas respondidas"
        aria-valuemin={0}
        aria-valuemax={3}
        aria-valuenow={answered}
      >
        {[0, 1, 2].map((i) => (
          <span key={i} class={i < answered ? 'on' : ''} />
        ))}
      </div>
      <fieldset class="card quick-q" disabled={saving}>
        <legend>
          ¿Cómo te sientes? <span class="muted">(opcional)</span>
        </legend>
        <div class="mood-opts">
          {MOODS.map((m) => (
            <button
              key={m.value}
              type="button"
              class={mood === m.value ? 'mood-opt on' : 'mood-opt'}
              aria-pressed={mood === m.value}
              aria-label={`¿Cómo te sientes? ${m.label}`}
              onClick={() => setMood(m.value)}
            >
              <span class="mood-emoji" aria-hidden="true">
                {m.emoji}
              </span>
              <span class="mood-label">{m.label}</span>
            </button>
          ))}
        </div>
      </fieldset>
      {QUESTIONS.map((q) => (
        <fieldset key={q.key} class="card quick-q" disabled={saving}>
          <legend>{q.title}</legend>
          <div class={`quick-opts n${q.options.length}`}>
            {q.options.map((o) => (
              <button
                key={o.value}
                type="button"
                class={answers[q.key] === o.value ? 'quick-opt on' : 'quick-opt'}
                aria-pressed={answers[q.key] === o.value}
                aria-label={`${q.title} ${o.label}`}
                onClick={() => void pick(q.key, o.value)}
              >
                <span class="quick-emoji" aria-hidden="true">
                  {o.emoji}
                </span>
                <span>{o.label}</span>
              </button>
            ))}
          </div>
          {q.key === 'pain' && hasPain && (
            <div class="pain-detail">
              <div class="pain-anatomy-box">
                <div class="pain-body-tabs" role="tablist" aria-label="Vista anatómica">
                  <button
                    type="button"
                    role="tab"
                    class={`musc-tab${bodySide === 'front' ? ' on' : ''}`}
                    aria-selected={bodySide === 'front'}
                    onClick={() => setBodySide('front')}
                  >
                    <span>Frente</span>
                    {selectedZones.filter((z) => (PAIN_FRONT_ZONES as readonly string[]).includes(z)).length > 0 && (
                      <span class="pain-tab-badge num">
                        {selectedZones.filter((z) => (PAIN_FRONT_ZONES as readonly string[]).includes(z)).length}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    class={`musc-tab${bodySide === 'back' ? ' on' : ''}`}
                    aria-selected={bodySide === 'back'}
                    onClick={() => setBodySide('back')}
                  >
                    <span>Espalda</span>
                    {selectedZones.filter((z) => (PAIN_BACK_ZONES as readonly string[]).includes(z)).length > 0 && (
                      <span class="pain-tab-badge num">
                        {selectedZones.filter((z) => (PAIN_BACK_ZONES as readonly string[]).includes(z)).length}
                      </span>
                    )}
                  </button>
                </div>
                <div class="pain-anatomy-stage">
                  <PainAnatomySvg side={bodySide} selectedZones={selectedZones} onToggle={toggleZone} />
                </div>
              </div>
              <p class="muted pain-detail-label">¿Dónde? (puedes elegir varias)</p>
              <div class="chips" role="group" aria-label="Zonas de dolor">
                {PAIN_ZONES.map((z) => {
                  const on = selectedZones.includes(z.id);
                  return (
                    <button
                      key={z.id}
                      type="button"
                      class={on ? 'chip on' : 'chip'}
                      aria-pressed={on}
                      onClick={() => toggleZone(z.id)}
                    >
                      {z.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  class={selectedZones.length === 0 ? 'chip on' : 'chip'}
                  aria-pressed={selectedZones.length === 0}
                  onClick={() => setSelectedZones([])}
                >
                  General
                </button>
              </div>
              {selectedZones.length > 0 && (
                <p class="pain-note" aria-live="polite">
                  {(() => {
                    const labels = PAIN_ZONES.filter((z) => selectedZones.includes(z.id)).map((z) => z.label);
                    if (labels.length <= 2) return `Hoy cuidamos: ${labels.join(' y ')} en Ejercicio.`;
                    return `Hoy cuidamos: ${labels[0]}, ${labels[1]} y ${labels.length - 2} más en Ejercicio.`;
                  })()}
                </p>
              )}
              <p class="muted pain-detail-label-next">Intensidad</p>
              <div class="chips" role="group" aria-label="Intensidad del dolor">
                {(['leve', 'medio', 'fuerte'] as const).map((levelKey) => (
                  <button
                    key={levelKey}
                    type="button"
                    class={intensity === levelKey ? 'chip on' : 'chip'}
                    aria-pressed={intensity === levelKey}
                    onClick={() => setIntensity(levelKey)}
                  >
                    {INTENSITY_CONFIG[levelKey].label}
                  </button>
                ))}
              </div>
              <div class="pain-detail-actions">
                <button
                  type="button"
                  class="btn primary full"
                  disabled={saving || !canSavePain}
                  onClick={() => void savePain()}
                >
                  Guardar
                </button>
              </div>
            </div>
          )}
        </fieldset>
      ))}
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      <button type="button" class="link quick-more" onClick={onMore}>
        Más detalle: horas, captura del reloj, zonas de dolor y peso
      </button>
    </main>
  );
}
