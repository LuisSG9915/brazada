import { useEffect, useRef, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { IconChart, IconDrop, IconHome, IconPlus, IconSparkles, IconUtensils, IconWave } from './Icons';
import { queryDate, todayLocal } from '../today';
import { addWater } from '../water';
import { QuickLog } from './QuickLog';

/** Rutas donde se muestra la barra: las pantallas principales, no los formularios. */
const TAB_PATHS = ['/', '/progreso'];

export function TabBar() {
  const { path } = useLocation();
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [dictating, setDictating] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => setOpen(false), [path]);
  useEffect(() => { if (!open) setDictating(false); }, [open]);
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!TAB_PATHS.includes(path)) return null;
  const date = queryDate();
  const suffix = date ? `?date=${date}` : '';

  async function onWater() {
    setOpen(false);
    await addWater(date ?? todayLocal());
    showToast('+250 ml de agua');
  }

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 1500);
  }

  const tab = (href: string, label: string, icon: preact.ComponentChildren, active: boolean) => (
    <a class={`tb-tab${active ? ' active' : ''}`} href={href} aria-current={active ? 'page' : undefined}>
      {icon}<span>{label}</span>
    </a>
  );

  return (
    <>
      {open && (
        <div class="sheet-backdrop" onClick={() => setOpen(false)}>
          <div class="sheet" role="dialog" aria-modal="true" aria-label="Registrar" onClick={(e) => e.stopPropagation()}>
            {dictating ? <QuickLog date={date ?? todayLocal()} onDone={(msg) => { setOpen(false); showToast(msg); }} /> : <>
            <a class="sheet-card" href={`/comida/nueva${suffix}`}><IconUtensils size={26} /><span>Comida</span></a>
            <a class="sheet-card" href={`/entreno/nuevo${suffix}`}><IconWave size={26} /><span>Entreno</span></a>
            <button type="button" class="sheet-card" onClick={() => void onWater()} aria-label="+250 ml de agua">
              <IconDrop size={26} /><span>Agua</span><small>+250 ml</small>
            </button>
            <button type="button" class="sheet-card" onClick={() => setDictating(true)}>
              <IconSparkles size={26} /><span>Dictado rápido</span>
            </button>
            </>}
          </div>
        </div>
      )}
      {toast && <div class="tab-toast" role="status">{toast}</div>}
      <nav class="tabbar" aria-label="Secciones">
        {tab(`/${suffix}`, 'Hoy', <IconHome size={22} />, path === '/')}
        {tab(`/comida/nueva${suffix}`, 'Comer', <IconUtensils size={22} />, false)}
        <button type="button" class="tab-fab" aria-label="Registrar" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <IconPlus size={26} />
        </button>
        {tab(`/entreno/sugerido${suffix}`, 'Entrenar', <IconWave size={22} />, false)}
        {tab('/progreso', 'Progreso', <IconChart size={22} />, path === '/progreso')}
      </nav>
    </>
  );
}
