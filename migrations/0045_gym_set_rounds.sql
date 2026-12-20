-- Intervalos recetados en el bloque de cardio: sin este dato no se sabe si la sesión quedó completa.
ALTER TABLE gym_sets ADD COLUMN rounds INTEGER CHECK (rounds IS NULL OR rounds BETWEEN 1 AND 60);
