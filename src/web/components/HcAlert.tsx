import { useEffect, useState } from 'preact/hooks';
import { hcBgStatus } from '../health-bg';
import { IconAlert } from './Icons';

/**
 * Aviso en Hoy cuando la persona activó el sync en segundo plano y Android le quitó el permiso: sin él, el
 * trabajo se detiene en silencio. La sesión caducada no se avisa aquí: se renueva sola al abrir la app.
 */
export function HcAlert() {
  const [lost, setLost] = useState(false);
  useEffect(() => {
    let alive = true;
    const check = () => {
      if (document.visibilityState === 'hidden') return;
      void hcBgStatus().then((s) => {
        if (alive) setLost(Boolean(s?.available && s.featureAvailable && s.enabled && !s.granted));
      });
    };
    check();
    // Al volver de los ajustes de Android el permiso pudo cambiar.
    document.addEventListener('visibilitychange', check);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  if (!lost) return null;
  return (
    <div class="banner banner-alert" role="status">
      <div class="banner-lead">
        <span class="banner-icon">
          <IconAlert size={18} />
        </span>
        <p>Health Connect dejó de sincronizar en segundo plano: falta el permiso.</p>
      </div>
      <a class="btn" href="/perfil/salud#health-connect">
        Revisar
      </a>
    </div>
  );
}
