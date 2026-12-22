-- Fotos de progreso del cuerpo. La imagen vive en R2 (`<user_id>/progress/<id>.<ext>`); aquí solo su referencia.
-- Una por pose y día: repetirla reemplaza la anterior. No pasan por la sincronización: el teléfono no guarda copia.
CREATE TABLE progress_photos (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  pose TEXT NOT NULL CHECK (pose IN ('frente','lado','espalda')),
  photo_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (user_id, local_date, pose)
);
CREATE INDEX idx_progress_photos_key ON progress_photos(photo_key);

-- Permiso aparte del de datos de salud: sin él no se acepta ninguna foto del cuerpo.
ALTER TABLE users ADD COLUMN photos_consent_at TEXT;
