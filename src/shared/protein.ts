import { fold, singular } from './food-query';

export type Protein =
  | 'pollo'
  | 'pavo'
  | 'res'
  | 'cerdo'
  | 'pescado'
  | 'atun'
  | 'salmon'
  | 'tilapia'
  | 'mojarra'
  | 'sardina'
  | 'mariscos'
  | 'huevo'
  | 'carne';

/** Palabra (sin acentos, en singular) → proteína que nombra. */
const WORDS = new Map<string, Protein>([
  ['pollo', 'pollo'],
  ['pechuga', 'pollo'],
  ['pavo', 'pavo'],
  ['res', 'res'],
  ['bistec', 'res'],
  ['bistece', 'res'],
  ['biste', 'res'],
  ['arrachera', 'res'],
  ['cerdo', 'cerdo'],
  ['puerco', 'cerdo'],
  ['jamon', 'cerdo'],
  ['chorizo', 'cerdo'],
  ['tocino', 'cerdo'],
  ['carnita', 'cerdo'],
  ['pescado', 'pescado'],
  ['atun', 'atun'],
  ['salmon', 'salmon'],
  ['tilapia', 'tilapia'],
  ['mojarra', 'mojarra'],
  ['sardina', 'sardina'],
  ['marisco', 'mariscos'],
  ['camaron', 'mariscos'],
  ['huevo', 'huevo'],
  ['carne', 'carne'],
]);

/** Nombres genéricos y lo que pueden ser. */
const GENERIC: Partial<Record<Protein, Protein[]>> = {
  carne: ['res', 'cerdo'],
  pescado: ['atun', 'salmon', 'tilapia', 'mojarra', 'sardina'],
};

const NEGATIONS = new Set(['sin', 'no', 'ni']);
/** Palabras que pueden ir entre la negación y lo negado: "no es de pollo". */
const BRIDGES = new Set('es era eran son fue de del con el la los las un una lleva tiene trae hay'.split(' '));

/** Palabras que nombran una proteína y no están negadas ("sin carne", "no es pollo", "ni res"). */
function affirmed(text: string): string[] {
  return fold(text)
    .split(/[^\p{L}\p{N}\s]+/u)
    .flatMap((part) => {
      // Tras una proteína negada solo sigue negado lo que se une con "de": "no es carne de res".
      let state: 'no' | 'negado' | 'tras proteína' = 'no';
      return (part.match(/[\p{L}\p{N}]+/gu) ?? []).map(singular).filter((w) => {
        if (NEGATIONS.has(w)) {
          state = 'negado';
          return false;
        }
        if (WORDS.has(w)) {
          if (state !== 'negado') {
            state = 'no';
            return true;
          }
          state = 'tras proteína';
          return false;
        }
        if (state === 'tras proteína') state = w === 'de' ? 'negado' : 'no';
        else if (!BRIDGES.has(w)) state = 'no';
        return false;
      });
    });
}

/** Proteínas que menciona un nombre. Lo negado no cuenta. */
export function proteinsOf(text: string): Set<Protein> {
  const words = affirmed(text);
  const found = new Set<Protein>(words.map((w) => WORDS.get(w)!));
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

/**
 * Proteínas de un alimento del catálogo. Si su nombre ya dice alguna, los alias solo suman animales concretos:
 * "Tilapia" con alias "pescado mojarra" sirve para mojarra, pero no para atún.
 */
export function foodProteins(name: string, aliases: string): Set<Protein> {
  const own = proteinsOf(name);
  const all = proteinsOf(`${name} | ${aliases}`);
  return own.size ? new Set([...own, ...[...all].filter((p) => !GENERIC[p])]) : all;
}

const compatible = (a: Protein, b: Protein): boolean =>
  a === b || Boolean(GENERIC[a]?.includes(b)) || Boolean(GENERIC[b]?.includes(a));

const overlap = (a: Set<Protein>, b: Set<Protein>): boolean => [...a].some((x) => [...b].some((y) => compatible(x, y)));

/** Un nombre, o las proteínas ya calculadas de un alimento. */
type Named = string | Set<Protein>;
const proteins = (n: Named): Set<Protein> => (typeof n === 'string' ? proteinsOf(n) : n);

/** true si ambos mencionan proteínas compatibles. */
export const sharesProtein = (a: Named, b: Named): boolean => overlap(proteins(a), proteins(b));

/** true si ambos mencionan proteína y ninguna es compatible; si uno no la menciona, no hay conflicto. */
export function proteinConflict(name: Named, food: Named): boolean {
  const a = proteins(name);
  const b = proteins(food);
  return a.size > 0 && b.size > 0 && !overlap(a, b);
}

/**
 * La pregunta de Tali Fitness sobre una proteína dudosa. El Worker la genera con esta función
 * y la pantalla la reconoce comparando con ella: el texto vive en un solo lugar.
 */
export const proteinAskPhrase = (name: string): string => `¿Es correcto «${name}»? Si no, escribe qué es.`;
