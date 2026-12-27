export type ThemePref = 'auto' | 'light' | 'dark';

const KEY = 'brazada.theme';
const COLORS = { light: '#f7f3eb', dark: '#1d1b18' };

export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

function resolve(pref: ThemePref): 'light' | 'dark' {
  if (pref !== 'auto') return pref;
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Pone el tema en <html> y ajusta color de barra y de controles nativos. */
export function applyTheme(pref: ThemePref = getThemePref()): void {
  if (typeof document === 'undefined') return;
  const t = resolve(pref);
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COLORS[t]);
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', t);
}

export function setThemePref(pref: ThemePref): void {
  try {
    if (pref === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {
    /* sin almacenamiento */
  }
  applyTheme(pref);
}

/** Aplica el tema al arrancar y sigue al sistema mientras la preferencia sea «auto». */
export function initTheme(): void {
  applyTheme();
  if (typeof matchMedia !== 'function') return;
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (getThemePref() === 'auto') applyTheme('auto');
  });
}
