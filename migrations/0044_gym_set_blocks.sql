-- Calentamiento y cardio por intervalos dentro de un entreno de pesas. block NULL = serie de pesas (filas anteriores).
ALTER TABLE gym_sets ADD COLUMN block TEXT CHECK (block IS NULL OR block IN ('calentamiento','principal','cardio'));
ALTER TABLE gym_sets ADD COLUMN duration_s INTEGER CHECK (duration_s IS NULL OR duration_s BETWEEN 1 AND 3600);
