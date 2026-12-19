-- Borrados de R2/Vectorize que quedan por hacer tras eliminar una cuenta (se reintentan desde el cron).
-- `user_id` no tiene FOREIGN KEY: el usuario ya no existe cuando se procesan.
CREATE TABLE pending_deletions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('r2_prefix', 'r2_keys', 'vectorize_ids')),
  payload TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_pending_deletions_next ON pending_deletions(next_at);
