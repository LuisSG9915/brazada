import { useEffect, useState } from 'preact/hooks';
import { localDb } from '../db/local';
import { isInstalled, isIos } from '../ios';

// Del dispositivo, no de la cuenta: no se borra al cerrar sesión.
const HIDDEN = 'brazada.ios_install_hidden';
const wasHidden = () => {
  try {
    return localStorage.getItem(HIDDEN) === '1';
  } catch {
    return false;
  }
};

/** Pasos para instalar en iPhone: solo la app instalada recibe avisos, y Safari puede borrar los datos de una pestaña sin uso. */
export function InstallIosCard({ dismissible = false }: { dismissible?: boolean }) {
  const [show, setShow] = useState(() => isIos() && !isInstalled() && !(dismissible && wasHidden()));
  const [pending, setPending] = useState(0);
  useEffect(() => {
    if (show)
      void localDb.outbox
        .count()
        .then(setPending)
        .catch(() => undefined);
  }, [show]);
  if (!show) return null;
  return (
    <section class="card" aria-label="Instalar en tu iPhone">
      <h2>Instala Tali Fitness en tu iPhone</h2>
      <p>Así abre como una app y puede mandarte avisos (iOS 16.4 o posterior).</p>
      <ol>
        <li>
          En Safari toca <strong>Compartir</strong>, el cuadro con la flecha hacia arriba.
        </li>
        <li>
          Elige <strong>Agregar a inicio</strong> y luego <strong>Agregar</strong>.
        </li>
        <li>Abre Tali Fitness desde el ícono nuevo e inicia sesión.</li>
        <li>
          En Perfil, entra a <strong>Recordatorios</strong> y actívalos.
        </li>
      </ol>
      {pending > 0 && (
        <p role="status">
          Antes de cambiar, conéctate a internet: hay registros que aún no suben a tu cuenta y la app instalada no los
          vería.
        </p>
      )}
      {dismissible && (
        <button
          type="button"
          class="btn full"
          onClick={() => {
            try {
              localStorage.setItem(HIDDEN, '1');
            } catch {
              /* sin almacenamiento */
            }
            setShow(false);
          }}
        >
          Ahora no
        </button>
      )}
    </section>
  );
}
