-- Respiración v2: más protocolos y datos de la sesión. SQLite no puede modificar un CHECK:
-- se reconstruye la tabla. Las filas existentes (caja, 478, suave) se copian tal cual y los campos
-- nuevos quedan en NULL. `kind` admite 'pausa' (reservado para una futura pausa de control);
-- el cliente todavía no la escribe. `pattern` ya no lleva lista cerrada: la valida zod y así un
-- patrón nuevo no obliga a reconstruir la tabla otra vez.
CREATE TABLE practice_logs_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('respiracion', 'descanso', 'pausa')),
  pattern TEXT NOT NULL CHECK (length(pattern) BETWEEN 1 AND 32),
  minutes REAL NOT NULL CHECK (minutes > 0 AND minutes <= 60),
  duration_sec INTEGER CHECK (duration_sec IS NULL OR (duration_sec > 0 AND duration_sec <= 3600)),
  cycles INTEGER CHECK (cycles IS NULL OR (cycles >= 0 AND cycles <= 1000)),
  rate_guided REAL CHECK (rate_guided IS NULL OR (rate_guided > 0 AND rate_guided <= 30)),
  mood_before INTEGER CHECK (mood_before IS NULL OR (mood_before BETWEEN 1 AND 5)),
  mood_after INTEGER CHECK (mood_after IS NULL OR (mood_after BETWEEN 1 AND 5)),
  trigger_context TEXT CHECK (trigger_context IS NULL OR trigger_context IN ('manual', 'post_workout', 'sleep', 'sos', 'night')),
  custom_phases TEXT CHECK (custom_phases IS NULL OR length(custom_phases) <= 500),
  logged_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  synced_at TEXT
);
INSERT INTO practice_logs_new (id, user_id, local_date, kind, pattern, minutes, logged_at, updated_at, deleted_at, synced_at)
  SELECT id, user_id, local_date, kind, pattern, minutes, logged_at, updated_at, deleted_at, synced_at FROM practice_logs;
DROP TABLE practice_logs;
ALTER TABLE practice_logs_new RENAME TO practice_logs;
CREATE INDEX practice_logs_user_date ON practice_logs(user_id, local_date);
CREATE INDEX practice_logs_sync ON practice_logs(user_id, synced_at);
