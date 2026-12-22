-- Hábitos propios. `kind`: check = sí/no; min = al menos `target`; max = como mucho `target`.
-- `source`: manual = se escribe en habit_logs; steps y sleep = sale de los datos del teléfono o reloj.
CREATE TABLE habits (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('check','min','max')),
  target REAL,
  unit TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','steps','sleep')),
  status TEXT NOT NULL DEFAULT 'activo' CHECK (status IN ('activo','archivado')),
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  synced_at TEXT
);
CREATE INDEX idx_habits_user_synced ON habits(user_id, synced_at);

-- Un registro por hábito y día: el id es `<habit_id>_<local_date>`.
CREATE TABLE habit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  habit_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  value REAL NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  synced_at TEXT
);
CREATE INDEX idx_habit_logs_user_synced ON habit_logs(user_id, synced_at);

-- Ejercicios propios: quitar uno lo archiva, porque las series guardadas siguen apuntando a él.
ALTER TABLE exercises ADD COLUMN archived_at TEXT;
CREATE INDEX idx_exercises_owner ON exercises(owner_user_id);
