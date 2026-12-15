-- Perfil de movimiento (sedentario | gym | deporte). Null = inferir de las actividades; sin backfill.
ALTER TABLE profiles ADD COLUMN movement_profile TEXT;
