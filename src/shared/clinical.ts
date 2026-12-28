/** Contexto clínico opcional del perfil: alergias, condiciones y medicamentos. */

export const ALLERGY_OPTIONS = [
  {
    id: 'leche',
    label: 'Leche',
    keywords: [
      'leche',
      'queso',
      'yogur',
      'yogurt',
      'crema',
      'mantequilla',
      'requesón',
      'requeson',
      'caseína',
      'caseina',
      'lactosa',
      'panela',
      'oaxaca',
      'manchego',
    ],
  },
  { id: 'huevo', label: 'Huevo', keywords: ['huevo', 'clara', 'yema', 'mayonesa'] },
  {
    id: 'trigo',
    label: 'Trigo / gluten',
    keywords: [
      'trigo',
      'pan',
      'bolillo',
      'harina',
      'pasta',
      'fideo',
      'galleta',
      'pastel',
      'torta',
      'pizza',
      'cereal',
      'cuscús',
      'cuscus',
      'cebada',
      'centeno',
    ],
  },
  { id: 'soya', label: 'Soya', keywords: ['soya', 'soja', 'tofu', 'edamame', 'tempeh'] },
  { id: 'cacahuate', label: 'Cacahuate', keywords: ['cacahuate', 'maní', 'mani'] },
  {
    id: 'nueces',
    label: 'Nueces y frutos secos',
    keywords: ['nuez', 'nueces', 'almendra', 'pistache', 'avellana', 'pecana', 'anacardo', 'marañón', 'maranon'],
  },
  {
    id: 'pescado',
    label: 'Pescado',
    keywords: [
      'pescado',
      'atún',
      'atun',
      'salmón',
      'salmon',
      'tilapia',
      'mojarra',
      'bacalao',
      'sardina',
      'trucha',
      'huachinango',
      'mero',
      'anchoa',
    ],
  },
  {
    id: 'mariscos',
    label: 'Mariscos',
    keywords: [
      'camarón',
      'camaron',
      'pulpo',
      'calamar',
      'almeja',
      'ostión',
      'ostion',
      'mejillón',
      'mejillon',
      'cangrejo',
      'langosta',
      'marisco',
    ],
  },
  { id: 'ajonjoli', label: 'Ajonjolí', keywords: ['ajonjolí', 'ajonjoli', 'sésamo', 'sesamo'] },
] as const;

export type AllergyId = (typeof ALLERGY_OPTIONS)[number]['id'];

export const CONDITION_OPTIONS = [
  { id: 'embarazo', label: 'Embarazo' },
  { id: 'lactancia', label: 'Lactancia' },
  { id: 'diabetes', label: 'Diabetes' },
  { id: 'hipertension', label: 'Hipertensión' },
  { id: 'renal', label: 'Enfermedad renal' },
  { id: 'tiroides', label: 'Tiroides' },
] as const;

export type ConditionId = (typeof CONDITION_OPTIONS)[number]['id'];

const ALLERGY_IDS = new Set<string>(ALLERGY_OPTIONS.map((o) => o.id));
const CONDITION_IDS = new Set<string>(CONDITION_OPTIONS.map((o) => o.id));

function parseIds<T extends string>(raw: unknown, allowed: Set<string>): T[] {
  let v: unknown = raw;
  if (typeof raw === 'string') {
    try {
      v = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(v)) return [];
  const out: T[] = [];
  for (const x of v) {
    if (typeof x === 'string' && allowed.has(x) && !out.includes(x as T)) out.push(x as T);
  }
  return out;
}

export const parseAllergies = (raw: unknown): AllergyId[] => parseIds<AllergyId>(raw, ALLERGY_IDS);
export const parseConditions = (raw: unknown): ConditionId[] => parseIds<ConditionId>(raw, CONDITION_IDS);

/** Guarda solo claves válidas; lista vacía = null (sin dato / ninguna). */
export function serializeList(ids: readonly string[], allowed: Set<string>): string | null {
  const clean = [...new Set(ids.filter((id) => allowed.has(id)))];
  return clean.length ? JSON.stringify(clean) : null;
}
export const serializeAllergies = (ids: readonly string[]) => serializeList(ids, ALLERGY_IDS);
export const serializeConditions = (ids: readonly string[]) => serializeList(ids, CONDITION_IDS);

export const hasPregnancyOrLactation = (conditions: readonly string[]): boolean =>
  conditions.includes('embarazo') || conditions.includes('lactancia');

const ALLOWED_ALLERGY_SET = ALLERGY_IDS;
const ALLOWED_CONDITION_SET = CONDITION_IDS;
export { ALLOWED_ALLERGY_SET, ALLOWED_CONDITION_SET };

export function allergyLabel(id: string): string {
  return ALLERGY_OPTIONS.find((o) => o.id === id)?.label ?? id;
}
export function conditionLabel(id: string): string {
  return CONDITION_OPTIONS.find((o) => o.id === id)?.label ?? id;
}

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

function hasKeyword(text: string, kw: string): boolean {
  const k = normalize(kw).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z])${k}(s|es)?([^a-z]|$)`).test(text);
}

/** Alérgenos seleccionados que aparecen en el nombre del alimento. */
export function matchesAllergens(foodName: string, allergies: readonly string[]): AllergyId[] {
  if (!foodName || allergies.length === 0) return [];
  const text = normalize(foodName);
  const found: AllergyId[] = [];
  for (const id of allergies) {
    const opt = ALLERGY_OPTIONS.find((o) => o.id === id);
    if (opt && opt.keywords.some((kw) => hasKeyword(text, kw))) found.push(opt.id);
  }
  return found;
}

/** Platillos y productos cuyo nombre no dice el ingrediente, según su receta habitual en México. */
const DISHES: Record<AllergyId, readonly string[]> = {
  leche: [
    'flan',
    'hot cake',
    'hotcake',
    'panqueque',
    'pancake',
    'helado',
    'nieve',
    'licuado',
    'malteada',
    'mollete',
    'pizza',
    'quesadilla',
    'sincronizada',
    'enchilada',
    'chilaquil',
    'entomatada',
    'enfrijolada',
    'enmolada',
    'lasaña',
    'pastel',
    'churro',
    'concha',
    'pan dulce',
    'dona',
    'capuchino',
    'latte',
    'chocolate',
    'cajeta',
    'rompope',
    'chile relleno',
    'esquite',
    'elote preparado',
    'elote',
    'gratinado',
    'natilla',
    'jocoque',
    'queso',
    'galleta',
    'sope',
    'tamal dulce',
  ],
  huevo: [
    'flan',
    'hot cake',
    'hotcake',
    'panqueque',
    'pancake',
    'pastel',
    'churro',
    'milanesa',
    'empanizado',
    'empanizada',
    'capeado',
    'capeada',
    'chile relleno',
    'concha',
    'pan dulce',
    'dona',
    'galleta',
    'merengue',
    'capirotada',
    'rompope',
    'waffle',
    'albóndiga',
    'helado',
    'omelette',
    'aderezo',
    'ensalada césar',
  ],
  trigo: [
    'hot cake',
    'hotcake',
    'panqueque',
    'pancake',
    'waffle',
    'churro',
    'mollete',
    'milanesa',
    'empanizado',
    'empanizada',
    'capeado',
    'capeada',
    'chile relleno',
    'concha',
    'dona',
    'sándwich',
    'sandwich',
    'hamburguesa',
    'hot dog',
    'burrito',
    'gringa',
    'sincronizada',
    'lasaña',
    'espagueti',
    'empanada',
    'mole',
    'albóndiga',
    'cerveza',
    'salsa de soya',
    'avena',
    'seitán',
    'sopa aguada',
    'flauta de harina',
    'capirotada',
  ],
  soya: ['salsa inglesa', 'teriyaki', 'sushi', 'chorizo', 'salchicha', 'aceite vegetal', 'embutido', 'surimi', 'miso'],
  cacahuate: ['mazapán', 'mole', 'enmolada', 'palanqueta', 'pipián', 'encacahuatado', 'salsa macha', 'granola'],
  nueces: [
    'mole',
    'enmolada',
    'granola',
    'mazapán',
    'nogada',
    'turrón',
    'pesto',
    'nutella',
    'pastel',
    'praliné',
    'galleta',
  ],
  pescado: ['ceviche', 'sushi', 'surimi', 'salsa inglesa', 'ensalada césar', 'taco estilo baja', 'aguachile'],
  mariscos: [
    'ceviche',
    'cóctel',
    'aguachile',
    'sushi',
    'paella',
    'surimi',
    'jaiba',
    'taco estilo baja',
    'vuelve a la vida',
  ],
  ajonjoli: ['mole', 'enmolada', 'hummus', 'tahini', 'pipián', 'salsa macha', 'granola', 'sushi', 'pan de hamburguesa'],
};

/** Alérgenos que el platillo suele llevar aunque su nombre no lo diga; sin los que ya detecta `matchesAllergens`. */
export function mayContainAllergens(foodName: string, allergies: readonly string[]): AllergyId[] {
  if (!foodName || allergies.length === 0) return [];
  const text = normalize(foodName);
  const sure = new Set<string>(matchesAllergens(foodName, allergies));
  return parseAllergies([...allergies]).filter((id) => !sure.has(id) && DISHES[id].some((d) => hasKeyword(text, d)));
}

/** Avisos de seguridad según condiciones (texto para la UI). */
export const CONDITION_NOTES: Record<ConditionId, string> = {
  embarazo: 'En embarazo no calculamos metas para bajar de peso; consulta a tu profesional de salud.',
  lactancia: 'En lactancia no calculamos metas para bajar de peso; consulta a tu profesional de salud.',
  diabetes: 'Las metas no ajustan insulina ni glucosa; revisa tus números con tu profesional.',
  hipertension: 'Revisa con tu profesional el sodio y tu tratamiento.',
  renal: 'En enfermedad renal la proteína y los líquidos deben ajustarse con tu profesional.',
  tiroides: 'El tratamiento de tiroides puede cambiar tu peso y apetito; coméntalo con tu profesional.',
};

/** Medicamento: solo texto libre; la app no revisa interacciones. */
export const MEDICATION_MAX = 300;
