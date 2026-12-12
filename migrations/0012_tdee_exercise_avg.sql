-- Promedio diario de kcal netas de ejercicio de la semana medida: permite sumar solo el ejercicio de cada día al TDEE adaptativo.
ALTER TABLE tdee_estimates ADD COLUMN exercise_avg_kcal REAL;
