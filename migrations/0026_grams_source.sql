-- De dónde salieron los gramos de cada alimento; sirve para mostrar el rango de kcal.
-- NULL = fila anterior a esta columna: el rango deduce el origen y no se rellena nada.
ALTER TABLE meal_items ADD COLUMN grams_source TEXT
  CHECK (grams_source IN ('foto', 'texto', 'cuenta', 'ajuste', 'persona'));
