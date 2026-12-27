const KEY = 'brazada.checkin_result';

/** Resumen en una frase de lo que significa el check-in: Hoy lo muestra una sola vez al volver. */
export function checkinSummary(a: { sleep: number; energy: number; painZones: string[]; pain: boolean }): string {
  const low = a.sleep >= 6 || a.energy >= 6;
  const parts: string[] = [];
  if (a.pain) {
    parts.push(
      a.painZones.length
        ? `Cuidaremos ${a.painZones.join(', ').toLowerCase()} en tu sugerencia de hoy`
        : 'Tendremos en cuenta tu molestia en la sugerencia de hoy',
    );
  }
  if (low) parts.push(a.pain ? 'con una sesión suave' : 'Hoy conviene una sesión suave y con calma');
  else if (!a.pain) parts.push('Todo en orden: hoy puedes entrenar con normalidad');
  return `${parts.join(' ')}.`.replace(/\s+\./, '.');
}

export function setCheckinResult(text: string): void {
  try {
    sessionStorage.setItem(KEY, text);
  } catch {
    /* sin almacenamiento */
  }
}

/** Lee y borra el resumen pendiente. */
export function takeCheckinResult(): string | null {
  try {
    const v = sessionStorage.getItem(KEY);
    if (v) sessionStorage.removeItem(KEY);
    return v;
  } catch {
    return null;
  }
}
