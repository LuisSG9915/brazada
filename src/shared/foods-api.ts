/** Tipos compartidos entre Worker y cliente para alimentos con código, revisión y porciones. */
export type PortionSource = 'etiqueta' | 'off' | 'ia' | 'usuario';
export type ReviewStatus = 'pendiente' | 'aprobado' | 'oculto';

/** Medida casera adicional de un alimento ("1 cucharada" = 15 g). */
export type FoodPortion = { label: string; grams: number };

/** Tolera ausente, null, JSON inválido y entradas mal formadas: alimentos viejos del teléfono no traen `portions`. */
export function parsePortions(raw: unknown): FoodPortion[] {
  let v: unknown = raw;
  if (typeof raw === 'string') {
    try {
      v = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(v)) return [];
  return v.filter(
    (p): p is FoodPortion =>
      !!p && typeof p.label === 'string' && p.label !== '' && typeof p.grams === 'number' && p.grams > 0,
  );
}

export type FoodDraft = Partial<{
  name_es: string;
  brand: string;
  barcode: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  sodium_mg: number;
  default_portion_g: number;
  portion_label: string;
  portion_source: PortionSource;
}>;

export type BarcodeLookup<F> =
  | { status: 'found'; food: F }
  | { status: 'draft'; draft: FoodDraft }
  | { status: 'in_review' }
  | { status: 'not_found'; barcode: string };

export type LabelRead = { draft: FoodDraft; label_photo_key: string | null };
