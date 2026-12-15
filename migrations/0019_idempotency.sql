-- Respuestas de IA por clave de idempotencia: un reintento de la bandeja offline no vuelve a cobrar cuota.
-- status = 0 mientras la primera petición está en curso; se purgan a las 24 h.
CREATE TABLE idempotency_keys (
  user_id TEXT NOT NULL REFERENCES users(id),
  key TEXT NOT NULL,
  route TEXT NOT NULL,
  status INTEGER NOT NULL DEFAULT 0,
  body TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, key, route)
);
CREATE INDEX idempotency_keys_created ON idempotency_keys(created_at);
