-- Metas medibles: solo se guarda la meta; el avance se calcula desde los registros. Unidades: kg, cm, m y s/100 m.
CREATE TABLE goals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('weight','measure','strength','swim_distance','swim_pace','weekly')),
  metric TEXT, -- measure: columna de body_metrics
  exercise_id TEXT, -- strength
  target_value REAL NOT NULL,
  target_reps INTEGER, -- strength
  target_weeks INTEGER, -- weekly
  start_value REAL NOT NULL,
  start_date TEXT NOT NULL,
  target_date TEXT,
  completed_at TEXT, -- se fija una vez: una meta cumplida no se reabre
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  synced_at TEXT
);
CREATE INDEX idx_goals_user_synced ON goals(user_id, synced_at);
