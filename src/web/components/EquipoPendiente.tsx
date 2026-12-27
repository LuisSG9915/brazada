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

/** Para quien entrena en casa: el acceso a su equipo y, si no ha dicho qué tiene, una tarjeta que se cierra una vez y no vuelve. */
export function EquipoPendiente() {
  const [hidden, setHidden] = useState(closed);
  const tp = cachedTrainingProfile();
  if (!tp?.activities.includes('casa')) return null;
  if (hidden || tp.equipment?.casa_detalle)
    return (
      <p class="gear-link">
        <a class="link" href="/perfil/equipo">
          Mi equipo
        </a>
      </p>
    );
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
