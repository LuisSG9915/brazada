/** Dígito verificador GS1 para los dígitos dados (sin el verificador). */
function gs1Check(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const d = Number(body[body.length - 1 - i]);
    sum += i % 2 === 0 ? d * 3 : d;
  }
  return (10 - (sum % 10)) % 10;
}

const validGs1 = (code: string) => gs1Check(code.slice(0, -1)) === Number(code.at(-1));

/** Expande el núcleo de 6 dígitos de un UPC-E a los 10 dígitos centrales de un UPC-A. */
function upcECore(c: string): string {
  const [d1, d2, d3, d4, d5, d6] = c;
  if (d6 <= '2') return `${d1}${d2}${d6}0000${d3}${d4}${d5}`;
  if (d6 === '3') return `${d1}${d2}${d3}00000${d4}${d5}`;
  if (d6 === '4') return `${d1}${d2}${d3}${d4}00000${d5}`;
  return `${d1}${d2}${d3}${d4}${d5}0000${d6}`;
}

/** EAN-8, EAN-13, UPC-A o UPC-E (6 u 8 dígitos) con dígito verificador válido. */
export function isValidBarcode(code: string): boolean {
  if (!/^\d+$/.test(code)) return false;
  if (code.length === 12 || code.length === 13) return validGs1(code);
  if (code.length === 6) return true; // UPC-E sin sistema ni verificador: no hay nada que verificar.
  if (code.length === 8) {
    if (validGs1(code)) return true; // EAN-8
    if (code[0] !== '0' && code[0] !== '1') return false;
    const upcA = code[0] + upcECore(code.slice(1, 7));
    return gs1Check(upcA) === Number(code[7]);
  }
  return false;
}

const plural = (w: string) => (/[aeiouáéíóú]$/i.test(w) ? `${w}s` : `${w}es`);

/** "1 pieza" con n=2 → "2 piezas"; n=0.5 → "½ pieza"; sin "1 " al inicio → "2 × porción". */
export function portionCountLabel(label: string, n: number): string {
  const qty = n === 0.5 ? '½' : String(n);
  const m = /^1 (\S+)(.*)$/.exec(label);
  if (!m) return `${qty} × ${label}`;
  const [, word, rest] = m;
  return `${qty} ${n > 1 ? plural(word) : word}${rest}`;
}
