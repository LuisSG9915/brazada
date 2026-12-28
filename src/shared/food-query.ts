/** Palabras que describen cuánto o en qué medida, no qué alimento es. Se comparan sin acentos. */
export const IGNORED = new Set(
  (
    'un una unos unas uno dos tres cuatro cinco seis siete ocho nueve diez medio media de del la el los las al a con y ' +
    'plato platos taza tazas vaso vasos pieza piezas orden ordenes porcion porciones ' +
    'cucharada cucharadas cucharadita cucharaditas rebanada rebanadas ' +
    'g gr gramos kg kilo ml l litro litros'
  ).split(' '),
);

export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Singular simple en español: "tamales" → "tamal", "tacos" → "taco". Solo palabras de 4 letras o más. */
export function singular(w: string): string {
  if (w.length < 4) return w;
  if (/[lrndj]es$/.test(fold(w))) return w.slice(0, -2);
  if (/s$/.test(w)) return w.slice(0, -1);
  return w;
}

const words = (s: string) => (fold(s).match(/[\p{L}\p{N}]+/gu) ?? []).map(singular);
/** Cómo está preparado o presentado, no qué es: «Avena cocida con agua» sigue siendo avena. */
const STATE = new Set(
  words(
    'cocido cocida asado asada crudo cruda natural entero entera horneado horneada tostado tostada fresco fresca ' +
      'preparado preparada drenado frito frita cubo rebanado rebanada blanco blanca con sin sal agua cascara en',
  ),
);
const PREPOSITION = new Set(['de', 'con', 'en', 'a', 'al', 'sin', 'para']);
/** Tras el nombre, dicen que es otro platillo: «chile relleno», «pollo guisado», «arroz con leche». */
const MODIFIER = new Set([
  ...PREPOSITION,
  ...words(
    'relleno rellena poblano guisado guisada molido molida revuelto dulce refrito refrita estrellado mexicana seco',
  ),
]);

/**
 * El alimento es lo que se pidió y no solo algo que contiene esa palabra («chile» no es «chile relleno de queso»,
 * «pescado» no es «taco de pescado»). Los alias vienen en un solo texto sin separador.
 */
export function isSameFood(query: string, name: string, aliases = ''): boolean {
  const useful = (s: string) => new Set(words(s).filter((x) => !IGNORED.has(x)));
  const q = useful(query);
  if (!q.size) return false;
  const n = useful(name);
  if ([...q].every((x) => n.has(x)) && [...n].every((x) => q.has(x) || STATE.has(x))) return true;
  const phrase = words(query).filter((x, i, all) => !(IGNORED.has(x) && !all.slice(0, i).some((y) => !IGNORED.has(y))));
  const a = words(aliases);
  return a.some(
    (_, i) =>
      phrase.every((x, k) => a[i + k] === x) &&
      !PREPOSITION.has(a[i - 1] ?? '') &&
      !MODIFIER.has(a[i + phrase.length] ?? ''),
  );
}

/** «Mantequilla con sal» o «sin sal»: lo pedido solo acompaña al alimento, así que ni siquiera es un parecido. */
export const isOnlyExtra = (query: string, name: string): boolean =>
  ` ${words(name).join(' ')} `.match(new RegExp(` (?:con|sin) ${words(query).join(' ')} `)) != null;

export const isRaw = (name: string) => /\bcrud[oa]s?\b/.test(fold(name));

/**
 * Palabras útiles de una búsqueda: un grupo por palabra, con la palabra y su singular.
 * Se ignoran cantidades y medidas ("2 tacos", "un plato de"); si no queda nada, se usan todas.
 */
export function foodTokens(q: string): string[][] {
  const words =
    q
      .normalize('NFC')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  // Un número es cantidad si solo hay palabras ignoradas u otros números antes ("1 1/2 tazas de", "un 1/2 plato").
  let leading = true;
  let useful = words.filter((w) => {
    const num = /^\p{N}+$/u.test(w);
    if (IGNORED.has(fold(w))) return false;
    if (num && leading) return false;
    leading = false;
    return true;
  });
  if (!useful.length) useful = words;
  return useful.map((w) => {
    const s = singular(w);
    return s === w ? [w] : [w, s];
  });
}
