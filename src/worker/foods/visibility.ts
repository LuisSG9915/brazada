/**
 * Única regla de qué alimentos ve un usuario (requiere `:uid`, usar con `scoped`):
 * los suyos, los globales sin revisión (USDA) o aprobados, y los compartidos que él mismo subió
 * aunque sigan pendientes u ocultos (para no perder lo que ya anotó).
 */
export function visibleFood(alias?: string): string {
  const p = alias ? `${alias}.` : '';
  return `(${p}owner_user_id = :uid
    OR (${p}owner_user_id IS NULL AND (${p}review_status IS NULL OR ${p}review_status = 'aprobado'))
    OR (${p}owner_user_id IS NULL AND ${p}created_by = :uid))`;
}
