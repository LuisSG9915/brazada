import { useState } from 'preact/hooks';
import { cachedTrainingProfile } from '../training-profile';

const KEY = 'brazada.gear_prompt_closed';
const closed = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return true;
  }
};

/** Entrena en casa y no ha dicho qué pesos ni qué banco tiene. Se cierra una vez y no vuelve. */
export function EquipoPendiente() {
  const [hidden, setHidden] = useState(closed);
  const tp = cachedTrainingProfile();
  if (hidden || !tp?.activities.includes('casa') || tp.equipment?.casa_detalle) return null;
  return (
    <section class="card" aria-labelledby="equipo-pendiente">
      <h2 id="equipo-pendiente">Dinos qué pesos tienes</h2>
      <p class="muted">Así en casa solo te sugerimos lo que sí puedes hacer.</p>
      <a class="btn primary full" href="/perfil/equipo">
        Completar mi equipo
      </a>
      <button
        type="button"
        class="link"
        onClick={() => {
          try {
            localStorage.setItem(KEY, '1');
          } catch {
            /* sin almacenamiento */
          }
          setHidden(true);
        }}
      >
        Ahora no
      </button>
    </section>
  );
}

/** Solo para quien entrena en casa. */
export const MiEquipoLink = () =>
  cachedTrainingProfile()?.activities.includes('casa') ? (
    <a class="link" href="/perfil/equipo">
      Mi equipo
    </a>
  ) : null;
