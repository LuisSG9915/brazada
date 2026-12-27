import { z } from 'zod';
import { isValidBarcode } from '../../shared/barcode';

const g100 = z.number().finite().min(0).max(100);
const mg = z.number().finite().min(0).max(50_000).nullish();
/** Alimento personal, valores por 100 g (el cliente convierte desde la etiqueta). */
export const personalFoodSchema = z
  .object({
    name_es: z.string().trim().min(2).max(80),
    aliases: z.string().trim().max(200).default(''),
    brand: z.string().trim().max(60).nullish(),
    barcode: z.string().trim().max(32).refine(isValidBarcode).nullish(),
    kcal: z.number().finite().min(0).max(900),
    protein_g: g100,
    carbs_g: g100,
    fat_g: g100,
    fiber_g: g100.nullish(),
    sodium_mg: mg,
    potassium_mg: mg,
    magnesium_mg: mg,
    calcium_mg: mg,
    iron_mg: mg,
    default_portion_g: z.number().finite().min(1).max(2000).nullish(),
    portion_label: z.string().trim().max(40).nullish(),
    source: z.enum(['user', 'ai']).default('user'),
    portion_source: z.enum(['etiqueta', 'off', 'ia', 'usuario']).nullish(),
    label_photo_key: z.string().max(120).nullish(),
  })
  .refine((f) => f.protein_g + f.carbs_g + f.fat_g <= 102, { message: 'macros > 100 g' });
