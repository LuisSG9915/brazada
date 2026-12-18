import { GEAR_ZONES, MASCOT_GEAR, MASCOT_MAX_LEVEL, type MascotState } from '../../shared/mascot';
import { useDialogFocus } from '../a11y';
import { useBackHandler } from '../back';
import { getMascotName } from '../mascot-name';
import { useTali } from '../tali';
import { Mascot } from './Mascot';

/** XP y avance al siguiente nivel; lo comparten el vestidor y Progreso. */
export function LevelProgress({ state }: { state: MascotState }) {
  return (
    <>
      <p class="muted">
        <span class="num">{state.xp}</span> XP
        {state.nextXp != null
          ? <> · faltan <span class="num">{state.nextXp - state.xp}</span> para <strong>{state.nextName}</strong></>
          : ' · ¡nivel máximo!'}
      </p>
      <progress max={100} value={state.pct} aria-label={state.nextName ? `Progreso al nivel ${state.level + 1}` : 'Nivel máximo'} />
    </>
  );
}

/** Nivel de Tali y accesorios: uno por zona; los bloqueados dicen en qué nivel llegan. */
export function Vestidor({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, worn, equip } = useTali();
  const ref = useDialogFocus(open, onClose);
  useBackHandler(open, onClose);
  if (!open) return null;
  const name = getMascotName();
  const level = state?.level ?? 1;

  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div ref={ref} class="vestidor" role="dialog" aria-modal="true" aria-label={`Vestidor de ${name}`} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div class="section-head">
          <h2>{name}</h2>
          <button type="button" class="sheet-close" aria-label="Cerrar" onClick={onClose}>×</button>
        </div>
        <div class="vestidor-top">
          <Mascot mood="happy" size={128} name={name} />
          {state
            ? <><p><strong>{state.name}</strong> · nivel {state.level} de {MASCOT_MAX_LEVEL}</p><LevelProgress state={state} /></>
            : <p class="muted">Con señal verás aquí su nivel.</p>}
        </div>
        {GEAR_ZONES.map(({ zone, label }) => (
          <div key={zone} class="vestidor-zone" role="group" aria-label={label}>
            <h3>{label}</h3>
            <div class="chips">
              {MASCOT_GEAR.filter((g) => g.zone === zone).map((g) => {
                const locked = g.level > level;
                const on = worn.includes(g.gear);
                return (
                  <button key={g.gear} type="button" class={on ? 'chip on' : 'chip'} disabled={locked} aria-pressed={on}
                    onClick={() => equip(zone, on ? null : g.gear)}>
                    {g.label}{locked ? ` · nivel ${g.level}` : ''}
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
