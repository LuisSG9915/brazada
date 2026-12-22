/**
 * Condición SQL: el día de la comida `m` está marcado como completo.
 * Los cálculos que comparan consumo contra meta o peso (balance 3d, colchón, TDEE) solo usan estos días:
 * un día a medio registrar parece un déficit que no existió.
 */
export const DAY_COMPLETE_SQL = `EXISTS (SELECT 1 FROM day_status ds
  WHERE ds.user_id = m.user_id AND ds.local_date = m.local_date AND ds.deleted_at IS NULL)`;
