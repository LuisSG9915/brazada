import { useEffect, useRef } from 'preact/hooks';
import { SOUNDSCAPE_IDS, SOUNDSCAPE_LABEL, type SoundscapeId } from '../../shared/breath/sound';
import { MOODS } from '../components/MoodPicker';
import type { BreathPrefs } from './presets';

const DISPLAY_ORDER: readonly SoundscapeId[] = ['silencio', ...SOUNDSCAPE_IDS.filter((id) => id !== 'silencio')];

export function MoodRow({
  label,
  value,
  onPick,
}: {
  label: string;
  value: number | null;
  onPick: (v: number | null) => void;
}) {
  return (
    <div class="breath-mood" role="group" aria-label={label}>
      {MOODS.map((m) => (
        <button
          key={m.value}
          type="button"
          class={value === m.value ? 'chip on' : 'chip'}
          aria-pressed={value === m.value}
          aria-label={m.label}
          onClick={() => onPick(value === m.value ? null : m.value)}
        >
          <span aria-hidden="true">{m.emoji}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * Hoja modal nativa `<dialog>` para ajustes de sonido, vibración y guía aérea.
 * Sigue la guía moderna de `<dialog>`: sin `role="dialog"` ni trampa manual de foco, respaldo de
 * clic fuera para navegadores sin `closedby`, guardas para `jsdom` y soporte de Atrás en Android.
 */
export function BreathSettingsSheet({
  open,
  onClose,
  prefs,
  onPrefChange,
  hapticsAvailable,
  onResetMinutes,
}: {
  open: boolean;
  onClose: () => void;
  prefs: BreathPrefs;
  onPrefChange: (patch: Partial<BreathPrefs>) => void;
  hapticsAvailable: boolean;
  /** null si ningún ritmo tiene una duración aceptada. */
  onResetMinutes: (() => void) | null;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const pushedHistoryRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Abrir / cerrar el `<dialog>` nativo con respaldo para jsdom.
  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open) {
      if (typeof el.showModal === 'function') {
        if (!el.open) el.showModal();
      } else {
        el.setAttribute('open', '');
      }
    } else if (el.open || el.hasAttribute('open')) {
      if (typeof el.close === 'function') el.close();
      else el.removeAttribute('open');
    }
  }, [open]);

  // Cierre nativo (Escape / closedby) → sincronizar estado.
  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    const handleClose = () => {
      el.returnValue = '';
      onCloseRef.current();
    };
    el.addEventListener('close', handleClose);
    return () => el.removeEventListener('close', handleClose);
  }, []);

  // Respaldo de light-dismiss por coordenadas cuando el navegador no soporta `closedby`.
  useEffect(() => {
    const el = dialogRef.current;
    if (!el || typeof HTMLDialogElement === 'undefined' || 'closedBy' in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = el.open && isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && el.open && isOutside(e)) {
        pressedOutside = false;
        if (typeof el.close === 'function') el.close();
        else el.removeAttribute('open');
      }
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
    };
  }, []);

  // Botón/gesto Atrás en Android: cierra la hoja en lugar de salir de `/respiracion`.
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    if (!window.history.state?.breathSheet) {
      window.history.pushState({ ...(window.history.state ?? {}), breathSheet: true }, '');
      pushedHistoryRef.current = true;
    }
    const onPop = () => {
      pushedHistoryRef.current = false;
      onCloseRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (pushedHistoryRef.current && window.history.state?.breathSheet) {
        pushedHistoryRef.current = false;
        window.history.back();
      }
    };
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      class="breath-sheet"
      aria-labelledby="breath-sheet-title"
      {...({ closedby: 'any' } as Record<string, unknown>)}
    >
      <div class="breath-sheet-inner">
        <div class="breath-sheet-head">
          <h2 id="breath-sheet-title">Ajustes</h2>
          <button type="button" class="icon-btn" aria-label="Cerrar ajustes" onClick={onClose}>
            ✕
          </button>
        </div>

        <div class="breath-sheet-section">
          <h3>Sonido</h3>
          <div class="chips" role="group" aria-label="Paisaje sonoro">
            {DISPLAY_ORDER.map((id) => (
              <button
                key={id}
                type="button"
                class={prefs.soundscape === id ? 'chip on' : 'chip'}
                aria-pressed={prefs.soundscape === id}
                onClick={() => onPrefChange({ soundscape: id, sound: id !== 'silencio' })}
              >
                {SOUNDSCAPE_LABEL[id]}
              </button>
            ))}
          </div>
          <p class="muted breath-sheet-note">
            {prefs.soundscape === 'oleaje' && 'Acorde suave con oleaje de ruido rosa.'}
            {prefs.soundscape === 'acorde' && 'Solo acorde tonal suave, sin ruido de fondo.'}
            {prefs.soundscape === 'campana' && 'Campanadas suaves al cambiar de fase.'}
            {prefs.soundscape === 'silencio' && 'Sin sonido inicial; podrás activarlo en sesión.'}
          </p>
        </div>

        <div class="breath-sheet-section breath-sheet-switches">
          {hapticsAvailable ? (
            <label class="breath-switch-row">
              <span>Vibrar al cambiar de fase</span>
              <input
                type="checkbox"
                role="switch"
                class="breath-switch"
                checked={prefs.haptics}
                onChange={(e) => onPrefChange({ haptics: (e.target as HTMLInputElement).checked })}
              />
            </label>
          ) : (
            <p class="muted breath-sheet-note">Tu dispositivo no soporta vibración; usa sonido y revisa el volumen.</p>
          )}
          <label class="breath-switch-row">
            <span>Mostrar por dónde respirar</span>
            <input
              type="checkbox"
              role="switch"
              class="breath-switch"
              checked={prefs.guide}
              onChange={(e) => onPrefChange({ guide: (e.target as HTMLInputElement).checked })}
            />
          </label>
          <label class="breath-switch-row">
            <span>Aprender de mis sesiones</span>
            <input
              type="checkbox"
              role="switch"
              class="breath-switch"
              checked={prefs.learn}
              onChange={(e) => onPrefChange({ learn: (e.target as HTMLInputElement).checked })}
            />
          </label>
          <p class="muted breath-sheet-note">
            «Sugerido ahora» compara cómo llegas y cómo terminas. Se calcula en tu teléfono; apagarlo no borra nada.
          </p>
        </div>

        {onResetMinutes && (
          <button type="button" class="btn" onClick={onResetMinutes}>
            Volver a las duraciones iniciales
          </button>
        )}

        <div class="breath-sheet-foot">
          <button type="button" class="btn primary full" onClick={onClose}>
            Listo
          </button>
        </div>
      </div>
    </dialog>
  );
}
