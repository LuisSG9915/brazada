-- Metas de la semana en la cuenta. Las medibles se cuentan desde los registros; solo las de texto llevan casilla (`done`).
CREATE TABLE week_goals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  week_start TEXT NOT NULL, -- lunes
  kind TEXT NOT NULL CHECK (kind IN ('text','workouts','complete_days','protein_days','water_days','sleep_nights')),
  target INTEGER, -- entrenos o días
  threshold REAL, -- mínimo por día: g de proteína, ml de agua u horas de sueño
  text TEXT,
  done INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  synced_at TEXT
);
CREATE INDEX idx_week_goals_user_synced ON week_goals(user_id, synced_at);
