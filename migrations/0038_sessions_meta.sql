-- Sesiones activas visibles para la persona: alta y último uso. Las filas viejas quedan en NULL
-- (la edad se deduce entonces del vencimiento). El id de sesión pasa a guardarse con hash ('h:'+sha256)
-- de forma perezosa, sin cerrar sesiones existentes.
ALTER TABLE sessions ADD COLUMN created_at TEXT;
ALTER TABLE sessions ADD COLUMN last_seen_at TEXT;
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
