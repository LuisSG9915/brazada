-- Registro del ciclo menstrual: un día por fila con flujo (0–4), síntomas (JSON), notas.
-- Estimación orientativa de bienestar; no es método anticonceptivo.
CREATE TABLE cycle_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  flow INTEGER CHECK (flow BETWEEN 0 AND 4),
  symptoms TEXT,
  notes TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  synced_at TEXT
);
CREATE INDEX cycle_logs_user_date ON cycle_logs(user_id, local_date);
CREATE INDEX cycle_logs_sync ON cycle_logs(user_id, synced_at);
