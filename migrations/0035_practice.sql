-- Sesiones de respiración y descanso (sustituyen el audio de HUAWEI Health+ con práctica propia).
CREATE TABLE practice_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('respiracion', 'descanso')),
  pattern TEXT NOT NULL CHECK (pattern IN ('caja', '478', 'suave')),
  minutes REAL NOT NULL CHECK (minutes > 0 AND minutes <= 60),
  logged_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  synced_at TEXT
);
CREATE INDEX practice_logs_user_date ON practice_logs(user_id, local_date);
CREATE INDEX practice_logs_sync ON practice_logs(user_id, synced_at);
