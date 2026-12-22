-- «Día completo»: la persona confirma que registró todo lo que comió ese día.
-- Una fila viva significa completo; desmarcar deja tombstone. Los días anteriores quedan sin marca.
CREATE TABLE day_status (
  id TEXT NOT NULL, -- dia_YYYY-MM-DD
  user_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  synced_at TEXT,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX idx_day_status_user_date ON day_status(user_id, local_date);
CREATE INDEX idx_day_status_user_synced ON day_status(user_id, synced_at);
