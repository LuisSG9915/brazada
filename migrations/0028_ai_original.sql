-- Lo que la IA propuso en el primer análisis, aunque la persona cambie el alimento o lo aclare después.
-- NULL en ambas = fila anterior a estas columnas o alimento que no vino de la IA.
ALTER TABLE meal_items ADD COLUMN ai_name TEXT;
ALTER TABLE meal_items ADD COLUMN ai_food_id TEXT;
