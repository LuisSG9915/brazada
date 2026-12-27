import { useEffect, useRef, useState } from 'preact/hooks';
import { GEAR_ZONES, MASCOT_GEAR, MASCOT_MAX_LEVEL, type MascotState } from '../../shared/mascot';
import { useDialogFocus } from '../a11y';
import { useBackHandler } from '../back';
import { getMascotName } from '../mascot-name';
import { TALI_SCENES, useTali, type TaliScene } from '../tali';
import { Mascot, type MascotMood } from './Mascot';

type MomentId = 'pet' | 'hug' | 'breathe' | 'celebrate';

const MOMENTS: readonly { id: MomentId; label: string; mood: MascotMood; reply: string }[] = [
  { id: 'pet', label: 'Acariciar', mood: 'happy', reply: 'Qué rico saludo. Aquí estoy contigo hoy.' },
  { id: 'hug', label: 'Abrazar', mood: 'rest', reply: 'Un abrazo calientito. Todo va a su paso.' },
  { id: 'breathe', label: 'Respirar', mood: 'swim', reply: 'Inhala lento… y suelta despacio los hombros.' },
  {
    id: 'celebrate',
    label: 'Celebrar',
    mood: 'celebrating',
    reply: '¡Qué bien lo estás haciendo, aunque sea un paso pequeño!',
  },
];

function SceneThumb({ id }: { id: TaliScene }) {
  if (id === 'azotea') {
    return (
      <svg viewBox="0 0 64 36" class="scene-thumb" aria-hidden="true">
        <rect width="64" height="36" fill="#f2c6a0" />
        <rect y="24" width="64" height="12" fill="#c9b296" />
        <path d="M0 22 H64" stroke="#9c866c" stroke-width="1.5" />
        <circle cx="48" cy="11" r="5" fill="#fff6df" />
        <rect x="48" y="21" width="7" height="5" rx="1" fill="#c85a32" />
      </svg>
    );
  }
  if (id === 'playa') {
    return (
      <svg viewBox="0 0 64 36" class="scene-thumb" aria-hidden="true">
        <rect width="64" height="36" fill="#bfe2df" />
        <rect y="18" width="64" height="18" fill="#74b8c7" />
        <path d="M0 28 Q20 22 40 27 T64 25 V36 H0 Z" fill="#ebd5b3" />
        <circle cx="48" cy="10" r="4.5" fill="#fff6df" />
      </svg>
    );
  }
  if (id === 'bosque') {
    return (
      <svg viewBox="0 0 64 36" class="scene-thumb" aria-hidden="true">
        <rect width="64" height="36" fill="#cfe0d3" />
        <path d="M0 25 Q22 18 44 24 T64 22 V36 H0 Z" fill="#8fa88b" />
        <path d="M10 26 L16 11 L22 26 Z M44 25 L50 9 L56 25 Z" fill="#53735b" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 36" class="scene-thumb" aria-hidden="true">
      <rect width="64" height="36" fill="#dfece4" />
      <path d="M0 22 Q20 14 40 22 T64 19 V36 H0 Z" fill="#c9d5c4" />
      <path d="M0 26 Q25 18 48 25 T64 23 V36 H0 Z" fill="#8fa88b" />
      <circle cx="48" cy="10" r="4.5" fill="#fff6df" />
    </svg>
  );
}

/** XP y avance al siguiente nivel; lo comparten el vestidor y Progreso. */
export function LevelProgress({ state }: { state: MascotState }) {
  return (
    <>
      <p class="muted">
        <span class="num">{state.xp}</span> XP
        {state.nextXp != null ? (
          <>
            {' '}
            · faltan <span class="num">{state.nextXp - state.xp}</span> para <strong>{state.nextName}</strong>
          </>
        ) : (
          ' · ¡nivel máximo!'
        )}
      </p>
      <progress
        max={100}
        value={state.pct}
        aria-label={state.nextName ? `Progreso al nivel ${state.level + 1}` : 'Nivel máximo'}
      />
    </>
  );
}

/** Nivel de Tali, momentos interactivos, escenarios del Diorama y accesorios (uno por zona). */
export function Vestidor({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, worn, equip, scene, setScene } = useTali();
  const ref = useDialogFocus(open, onClose);
  useBackHandler(open, onClose);
  const [moment, setMoment] = useState<MomentId | null>(null);
  const [savedMsg, setSavedMsg] = useState('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );
  useEffect(() => {
    if (!open) {
      setMoment(null);
      setSavedMsg('');
    }
  }, [open]);

  if (!open) return null;
  const name = getMascotName();
  const level = state?.level ?? 1;
  const activeMoment = MOMENTS.find((m) => m.id === moment) ?? null;

  const flashSaved = (msg: string) => {
    setSavedMsg(msg);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setSavedMsg(''), 1800);
  };

  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div
        ref={ref}
        class="vestidor"
        role="dialog"
        aria-modal="true"
        aria-label={`Vestidor de ${name}`}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="section-head">
          <h2>{name}</h2>
          <button type="button" class="sheet-close" aria-label="Cerrar" onClick={onClose}>
            ×
          </button>
        </div>
        <div class="vestidor-top">
          <Mascot mood={activeMoment?.mood ?? 'happy'} size={128} name={name} />
          {state ? (
            <>
              <p>
                <strong>{state.name}</strong> · nivel {state.level} de {MASCOT_MAX_LEVEL}
              </p>
              <LevelProgress state={state} />
            </>
          ) : (
            <p class="muted">Con señal verás aquí su nivel.</p>
          )}
          {activeMoment && (
            <p class="vestidor-moment-msg" aria-live="polite">
              {activeMoment.reply}
            </p>
          )}
          {savedMsg && (
            <p class="vestidor-saved" role="status" aria-live="polite">
              {savedMsg}
            </p>
          )}
        </div>

        <div class="vestidor-zone" role="group" aria-label={`Momentos con ${name}`}>
          <h3>Momentos</h3>
          <div class="vestidor-moments">
            {MOMENTS.map((m) => (
              <button
                key={m.id}
                type="button"
                class={`chip${moment === m.id ? ' on' : ''}`}
                aria-pressed={moment === m.id}
                onClick={() => setMoment(moment === m.id ? null : m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div class="vestidor-zone" role="group" aria-label="Escenario de Hoy">
          <h3>Escenario de Hoy</h3>
          <div class="vestidor-scenes">
            {TALI_SCENES.map((s) => (
              <button
                key={s.id}
                type="button"
                class={`scene-pick${scene === s.id ? ' on' : ''}`}
                aria-pressed={scene === s.id}
                onClick={() => {
                  setScene(s.id);
                  flashSaved('Escenario guardado ✓');
                }}
              >
                <SceneThumb id={s.id} />
                <span class="scene-pick-label">{s.label}</span>
              </button>
            ))}
          </div>
        </div>

        {GEAR_ZONES.map(({ zone, label }) => (
          <div key={zone} class="vestidor-zone" role="group" aria-label={label}>
            <h3>{label}</h3>
            <div class="chips">
              {MASCOT_GEAR.filter((g) => g.zone === zone).map((g) => {
                const locked = g.level > level;
                const on = worn.includes(g.gear);
                return (
                  <button
                    key={g.gear}
                    type="button"
                    class={on ? 'chip on' : 'chip'}
                    disabled={locked}
                    aria-pressed={on}
                    onClick={() => {
                      equip(zone, on ? null : g.gear);
                      flashSaved('Guardado ✓');
                    }}
                  >
                    {g.label}
                    {locked ? ` · nivel ${g.level}` : ''}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
