import { useEffect, useRef, useState } from 'preact/hooks';
import { fmtVolume } from '../../shared/units';
import { getUnits } from '../units';
import { isGentleMode } from '../gentle-mode';
import { celebrationText } from '../celebrate';
import { useLocation } from 'preact-iso';
import { IconCamera, IconMic, IconChart, IconCheck, IconCompass, IconDrop, IconHome, IconPlus, IconSparkles, IconUtensils, IconWave } from './Icons';
import { queryDate, todayLocal } from '../today';
import { addWater } from '../water';
import { QuickLog, DAY_CHANGED_EVENT } from './QuickLog';
import { remove } from '../db/local';
import { useBackHandler } from '../back';
import { useDialogFocus } from '../a11y';

/** Rutas donde se muestra la barra: las pantallas principales, no los formularios. */
const TAB_PATHS = ['/', '/descubre', '/progreso'];

export function TabBar() {
  const { path, route } = useLocation();
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [undoId, setUndoId] = useState<string | null>(null);
  const [dictating, setDictating] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => setOpen(false), [path]);
  useEffect(() => { if (!open) setDictating(false); }, [open]);
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);
  const visible = TAB_PATHS.includes(path);
  const dialogRef = useDialogFocus(visible && open, () => setOpen(false));
  useBackHandler(visible && open, () => setOpen(false));
  useBackHandler(visible && open && dictating, () => setDictating(false));

  if (!visible) return null;
  const date = queryDate();
  const suffix = date ? `?date=${date}` : '';

  async function onWater() {
    setOpen(false);
    const added = await addWater(date ?? todayLocal());
    setUndoId(added.id);
    showToast(isGentleMode() ? celebrationText('water', true) : `+${fmtVolume(250, getUnits())} de agua`);
  }

  async function onUndoWater() {
    if (!undoId) return;
    const id = undoId;
    setUndoId(null); setToast(null);
    await remove('water_log', id);
    window.dispatchEvent(new CustomEvent(DAY_CHANGED_EVENT, { detail: date ?? todayLocal() }));
  }

  // 4 s (WCAG 2.2.1): con 1.5 s no daba tiempo de leer ni de deshacer un toque por error.
  function showToast(msg: string) {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => { setToast(null); setUndoId(null); }, 4000);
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

  const tab = (href: string, label: string, icon: preact.ComponentChildren, active: boolean, replace = false) => (
    <a
      class={`tb-tab${active ? ' active' : ''}`}
      href={href}
      aria-current={active ? 'page' : undefined}
      onClick={replace ? (e) => { e.preventDefault(); e.stopPropagation(); route(href, true); } : undefined}
    >
      {icon}<span>{label}</span>
    </a>
  );

  return (
    <>
      {open && (
        <div class="sheet-backdrop" onClick={() => setOpen(false)}>
          <div ref={dialogRef} class="sheet" role="dialog" aria-modal="true" aria-label="Registrar" tabIndex={-1} onClick={(e) => e.stopPropagation()}>
            <div class="sheet-head">
              <strong>{dictating ? 'Dictado rápido' : 'Registrar'}</strong>
              <button type="button" class="sheet-close" aria-label="Cerrar" onClick={() => setOpen(false)}>×</button>
            </div>
            {dictating ? (
              <QuickLog
                date={date ?? todayLocal()}
                onBack={() => setDictating(false)}
                onDone={(msg) => { setOpen(false); showToast(msg); }}
              />
            ) : (
              <>
                <a class="sheet-card sheet-card-hero" href={`/comida/nueva?captura=foto${date ? `&date=${date}` : ''}`}><IconCamera size={26} /><span>Foto de comida</span></a>
                <a class="sheet-card" href={`/comida/nueva?captura=voz${date ? `&date=${date}` : ''}`}><IconMic size={26} /><span>Dictar comida</span></a>
                <a class="sheet-card" href={`/comida/nueva${suffix}`}><IconUtensils size={26} /><span>Comida</span></a>
                <a class="sheet-card" href={`/entreno/nuevo${suffix}`}><IconWave size={26} /><span>Entreno</span></a>
                <button type="button" class="sheet-card" onClick={() => void onWater()} aria-label={`+${fmtVolume(250, getUnits())} de agua`}>
                  <IconDrop size={26} /><span>Agua</span><small>+{fmtVolume(250, getUnits())}</small>
                </button>
                <a class="sheet-card" href={`/checkin${suffix}`}><IconCheck size={26} /><span>Check-in</span></a>
                <button type="button" class="sheet-card sheet-card-wide" onClick={() => setDictating(true)}>
                  <IconSparkles size={26} /><span>Dictado rápido</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {toast && (
        <div class="tab-toast" role="status">
          {toast}
          {undoId && <button type="button" class="link" onClick={() => void onUndoWater()}>Deshacer</button>}
        </div>
      )}
      <nav class="tabbar" aria-label="Secciones" onKeyDown={onNavKey}>
        {tab(`/${suffix}`, 'Hoy', <IconHome size={22} />, path === '/', true)}
        {tab('/descubre', 'Descubre', <IconCompass size={22} />, path === '/descubre', true)}
        {tab(`/comida/nueva${suffix}`, 'Comer', <IconUtensils size={22} />, false)}
        <button type="button" class="tab-fab" aria-label="Registrar" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <IconPlus size={26} />
        </button>
        {tab(`/entreno/sugerido${suffix}`, 'Entrenar', <IconWave size={22} />, false)}
        {tab('/progreso', 'Progreso', <IconChart size={22} />, path === '/progreso', true)}
      </nav>
    </>
  );
}
