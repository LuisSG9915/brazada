import { useEffect, useState } from 'preact/hooks';
import { fmtVolume } from '../../shared/units';
import { getUnits } from '../units';
import { useLocation } from 'preact-iso';
import {
  IconCamera,
  IconMic,
  IconChart,
  IconCheck,
  IconCompass,
  IconDrop,
  IconHome,
  IconPlus,
  IconScale,
  IconSparkles,
  IconUtensils,
  IconWave,
} from './Icons';
import { queryDate, todayLocal } from '../today';
import { QuickLog } from './QuickLog';
import { WeightForm } from './WeightForm';
import { useActionToast } from './ActionToast';
import { isGentleMode } from '../gentle-mode';
import { useBackHandler } from '../back';
import { useDialogFocus } from '../a11y';

/** Rutas donde se muestra la barra: las pantallas principales, no los formularios. */
const TAB_PATHS = ['/', '/descubre', '/entreno/sugerido', '/progreso'];

export function TabBar() {
  const { path, route } = useLocation();
  const [open, setOpen] = useState(false);
  const toast = useActionToast();
  /** Formulario abierto dentro de la hoja; null es el menú. */
  const [form, setForm] = useState<'voz' | 'peso' | null>(null);

  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) setForm(null);
  }, [open]);
  const visible = TAB_PATHS.includes(path);
  const dialogRef = useDialogFocus(visible && open, () => setOpen(false));
  useBackHandler(visible && open, () => setOpen(false));
  useBackHandler(visible && open && form !== null, () => setForm(null));

  if (!visible) return null;
  // El plan abre rutinas de días futuros: desde ahí la barra navega y registra en hoy, no en el futuro.
  const urlDate = queryDate();
  const date = urlDate && urlDate <= todayLocal() ? urlDate : null;
  const gentle = isGentleMode();
  const suffix = date ? `?date=${date}` : '';

  async function onWater() {
    setOpen(false);
    await toast.logWater(date ?? todayLocal());
  }

  // Flechas, Inicio y Fin mueven el foco entre los controles de la barra (Enter/Espacio los activan de forma nativa).
  function onNavKey(e: KeyboardEvent) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const items = Array.from((e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('.tb-tab, .tab-fab'));
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    e.preventDefault();
    const n = items.length;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + n) % n;
    items[next].focus();
  }

  /**
   * Enlaces de la hoja: la hoja detiene el clic, así que el router no lo vería y el navegador recargaría la app.
   * Reemplaza la entrada de historial que puso la hoja; con Ctrl/Cmd/Mayús manda el navegador.
   */
  const go = (e: MouseEvent) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    route((e.currentTarget as HTMLAnchorElement).getAttribute('href')!, true);
  };

  const tab = (href: string, label: string, icon: preact.ComponentChildren, active: boolean, replace = false) => (
    <a
      class={`tb-tab${active ? ' active' : ''}`}
      href={href}
      aria-current={active ? 'page' : undefined}
      onClick={
        replace
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              route(href, true);
            }
          : undefined
      }
    >
      {icon}
      <span>{label}</span>
    </a>
  );

  return (
    <>
      {open && (
        <div class="sheet-backdrop" onClick={() => setOpen(false)}>
          <div
            ref={dialogRef}
            class="sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Registrar"
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
          >
            <div class="sheet-head">
              <strong>
                {form === 'voz' ? 'Dictar entreno o agua' : form === 'peso' ? 'Registrar peso' : 'Registrar'}
              </strong>
              <button type="button" class="sheet-close" aria-label="Cerrar" onClick={() => setOpen(false)}>
                ×
              </button>
            </div>
            {form === 'peso' ? (
              <div class="card sheet-form">
                <WeightForm
                  id="sheet-weight"
                  date={date ?? todayLocal()}
                  autoFocus
                  onDone={(msg) => {
                    setOpen(false);
                    toast.show(msg);
                  }}
                />
              </div>
            ) : form === 'voz' ? (
              <QuickLog
                date={date ?? todayLocal()}
                onBack={() => setForm(null)}
                onDone={(msg) => {
                  setOpen(false);
                  toast.show(msg);
                }}
              />
            ) : (
              <>
                <a
                  class="sheet-card sheet-card-hero"
                  href={`/comida/nueva?captura=foto${date ? `&date=${date}` : ''}`}
                  onClick={go}
                >
                  <IconCamera size={26} />
                  <span>Foto de comida</span>
                </a>
                <a class="sheet-card" href={`/comida/nueva?captura=voz${date ? `&date=${date}` : ''}`} onClick={go}>
                  <IconMic size={26} />
                  <span>Dictar comida</span>
                </a>
                <a class="sheet-card" href={`/comida/nueva${suffix}`} onClick={go}>
                  <IconUtensils size={26} />
                  <span>Comida</span>
                </a>
                <a class="sheet-card" href={`/entreno/nuevo${suffix}`} onClick={go}>
                  <IconWave size={26} />
                  <span>Entreno</span>
                </a>
                <button
                  type="button"
                  class="sheet-card"
                  onClick={() => void onWater()}
                  aria-label={`+${fmtVolume(250, getUnits())} de agua`}
                >
                  <IconDrop size={26} />
                  <span>Agua</span>
                  <small>+{fmtVolume(250, getUnits())}</small>
                </button>
                <a class="sheet-card" href={`/checkin${suffix}`} onClick={go}>
                  <IconCheck size={26} />
                  <span>Check-in</span>
                </a>
                {!gentle && (
                  <button type="button" class="sheet-card" onClick={() => setForm('peso')}>
                    <IconScale size={26} />
                    <span>Peso</span>
                  </button>
                )}
                <button
                  type="button"
                  class={gentle ? 'sheet-card sheet-card-wide' : 'sheet-card'}
                  onClick={() => setForm('voz')}
                >
                  <IconSparkles size={26} />
                  <span>Dictar entreno o agua</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {toast.node}
      <nav class="tabbar" aria-label="Secciones" onKeyDown={onNavKey}>
        {tab(`/${suffix}`, 'Hoy', <IconHome size={22} />, path === '/', true)}
        {tab('/descubre', 'Descubre', <IconCompass size={22} />, path === '/descubre', true)}
        <button
          type="button"
          class="tab-fab"
          aria-label="Registrar"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <IconPlus size={26} />
        </button>
        {tab(`/entreno/sugerido${suffix}`, 'Ejercicio', <IconWave size={22} />, path === '/entreno/sugerido', true)}
        {tab('/progreso', 'Progreso', <IconChart size={22} />, path === '/progreso', true)}
      </nav>
    </>
  );
}
