-- Ola 3: preferencias en el perfil, pasos diarios (Health Connect) y combos rápidos.
-- Columnas nullables: clientes antiguos no las envían.
ALTER TABLE profiles ADD COLUMN mascot_name TEXT;
ALTER TABLE profiles ADD COLUMN detail_mode INTEGER;
ALTER TABLE recipes ADD COLUMN is_combo INTEGER;
-- Aparte de wellness: una fila creada solo por los pasos contaría como check-in del día.
CREATE TABLE daily_steps (
  user_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  steps INTEGER NOT NULL,
  source TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, local_date)
);
