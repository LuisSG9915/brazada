import { fold, singular } from './food-query';

export type Protein =
  | 'pollo' | 'pavo' | 'res' | 'cerdo' | 'pescado' | 'atun' | 'salmon' | 'tilapia' | 'mojarra' | 'sardina'
  | 'mariscos' | 'huevo' | 'carne';

/** Palabra (sin acentos, en singular) → proteína que nombra. */
const WORDS = new Map<string, Protein>([
  ['pollo', 'pollo'], ['pechuga', 'pollo'], ['pavo', 'pavo'],
  ['res', 'res'], ['bistec', 'res'], ['bistece', 'res'], ['biste', 'res'], ['arrachera', 'res'],
  ['cerdo', 'cerdo'], ['puerco', 'cerdo'], ['jamon', 'cerdo'], ['chorizo', 'cerdo'], ['tocino', 'cerdo'], ['carnita', 'cerdo'],
  ['pescado', 'pescado'], ['atun', 'atun'], ['salmon', 'salmon'], ['tilapia', 'tilapia'], ['mojarra', 'mojarra'], ['sardina', 'sardina'],
  ['marisco', 'mariscos'], ['camaron', 'mariscos'],
  ['huevo', 'huevo'], ['carne', 'carne'],
]);

/** Nombres genéricos y lo que pueden ser. */
const GENERIC: Partial<Record<Protein, Protein[]>> = {
  carne: ['res', 'cerdo'],
  pescado: ['atun', 'salmon', 'tilapia', 'mojarra', 'sardina'],
};

/** Proteínas que menciona un nombre. Lo negado ("sin carne") no cuenta. */
export function proteinsOf(text: string): Set<Protein> {
  const words = (fold(text).match(/[\p{L}\p{N}]+/gu) ?? []).map(singular);
  const found = new Set<Protein>();
  words.forEach((w, i) => {
    const p = words[i - 1] === 'sin' ? undefined : WORDS.get(w);
    if (p) found.add(p);
  });
  // "Jamón de pavo" y "pechuga de pavo" son pavo.
  if (found.has('pavo')) {
    if (words.includes('jamon')) found.delete('cerdo');
    if (words.includes('pechuga') && !words.includes('pollo')) found.delete('pollo');
  }
  // Si ya dice qué animal es, la palabra genérica no aporta: "carne de pavo" no es compatible con res.
  if ((['pollo', 'pavo', 'res', 'cerdo'] as const).some((p) => found.has(p))) found.delete('carne');
  if (GENERIC.pescado!.some((p) => found.has(p))) found.delete('pescado');
  return found;
}

const compatible = (a: Protein, b: Protein): boolean =>
  a === b || Boolean(GENERIC[a]?.includes(b)) || Boolean(GENERIC[b]?.includes(a));

const overlap = (a: Set<Protein>, b: Set<Protein>): boolean => [...a].some((x) => [...b].some((y) => compatible(x, y)));

/** true si ambos nombres mencionan proteínas compatibles. */
export const sharesProtein = (a: string, b: string): boolean => overlap(proteinsOf(a), proteinsOf(b));

/** true si ambos mencionan proteína y ninguna es compatible; si uno no la menciona, no hay conflicto. */
export function proteinConflict(name: string, food: string): boolean {
  const a = proteinsOf(name);
  const b = proteinsOf(food);
  return a.size > 0 && b.size > 0 && !overlap(a, b);
}
