-- Planes de entrenamiento multi-semana: nombre, objetivo opcional, inicio, duración (1–12 semanas),
-- días por semana (1–7) y estado (activo/archivado). Sincronizable como cualquier entidad.
CREATE TABLE plans (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  goal TEXT,
  start_date TEXT NOT NULL,
  weeks INTEGER NOT NULL CHECK (weeks BETWEEN 1 AND 12),
  days_per_week INTEGER NOT NULL CHECK (days_per_week BETWEEN 1 AND 7),
  status TEXT NOT NULL DEFAULT 'activo' CHECK (status IN ('activo','archivado')),
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  synced_at TEXT
);
CREATE INDEX plans_user ON plans(user_id, start_date);
CREATE INDEX plans_sync ON plans(user_id, synced_at);
