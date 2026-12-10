/** Tipos compartidos entre Worker y cliente para alimentos con código, revisión y porciones. */
export type PortionSource = 'etiqueta' | 'off' | 'ia' | 'usuario';
export type ReviewStatus = 'pendiente' | 'aprobado' | 'oculto';

export type FoodDraft = Partial<{
  name_es: string; brand: string; barcode: string; kcal: number; protein_g: number;
  carbs_g: number; fat_g: number; fiber_g: number; sodium_mg: number; default_portion_g: number;
  portion_label: string; portion_source: PortionSource;
}>;

export type BarcodeLookup<F> =
  | { status: 'found'; food: F }
  | { status: 'draft'; draft: FoodDraft }
  | { status: 'in_review' }
  | { status: 'not_found'; barcode: string };

export type LabelRead = { draft: FoodDraft; label_photo_key: string | null };
