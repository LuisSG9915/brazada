// "200 g", "1,5 kg", "1/4 de kilo", "medio kilo", "un cuarto de kilo". Sin ml, oz ni tamaños ("grande").
const WEIGHT = new RegExp(
  '(?<![\\p{L}\\d.,/])' +
    '(?:(?:(\\d+)\\s+)?(\\d+)/(\\d+)\\s*(?:de\\s+)?|(medio|cuarto(?:\\s+de)?)\\s+(?=k)|(\\d+(?:[.,]\\d+)?)\\s*)' +
    '(gramos?|grs?|g|kilos?|kg)(?![\\p{L}\\d])',
  'giu',
);

/** Pesos en gramos que la persona escribió, en orden y con repeticiones. */
export function statedWeights(text: string): number[] {
  return [...text.matchAll(WEIGHT)].flatMap(([, whole, num, den, word, plain, unit]) => {
    const qty = num
      ? Number(whole ?? 0) + Number(num) / Number(den)
      : word
        ? /^medio/i.test(word)
          ? 0.5
          : 0.25
        : Number(plain.replace(',', '.'));
    const grams = Math.round(qty * (/^k/i.test(unit) ? 1000 : 1) * 1000) / 1000;
    return Number.isFinite(grams) && grams > 0 ? [grams] : [];
  });
}

/**
 * Índices de los alimentos cuyos gramos (null = no participa) son un peso dicho, con 1 g de tolerancia.
 * Si hay más alimentos con ese peso que veces que se dijo, no se sabe de cuál es: ninguno.
 */
export function matchStatedWeights(grams: (number | null)[], stated: number[]): Set<number> {
  const matched = new Set<number>();
  for (const w of new Set(stated)) {
    const hits = grams.flatMap((g, i) => (g != null && Math.abs(g - w) <= 1 ? [i] : []));
    if (hits.length <= stated.filter((s) => s === w).length) hits.forEach((i) => matched.add(i));
  }
  return matched;
}
