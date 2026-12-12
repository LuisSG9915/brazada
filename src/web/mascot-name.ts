export const DEFAULT_MASCOT_NAME = 'Braza';
const KEY = 'brazada.mascot_name';

export function getMascotName(): string {
  try {
    return (typeof localStorage !== 'undefined' && localStorage.getItem(KEY)?.trim()) || DEFAULT_MASCOT_NAME;
  } catch {
    return DEFAULT_MASCOT_NAME;
  }
}

export function setMascotName(name: string): void {
  const clean = name.trim().slice(0, 20);
  try {
    if (clean && clean !== DEFAULT_MASCOT_NAME) localStorage.setItem(KEY, clean);
    else localStorage.removeItem(KEY);
  } catch { /* sin almacenamiento */ }
}
