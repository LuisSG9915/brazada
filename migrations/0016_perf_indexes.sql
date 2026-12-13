-- Índices de rendimiento en claves foráneas, filtros frecuentes y limpieza de expirados.
CREATE INDEX IF NOT EXISTS swim_sets_workout ON swim_sets(workout_id);
CREATE INDEX IF NOT EXISTS gym_sets_workout ON gym_sets(workout_id);
CREATE INDEX IF NOT EXISTS benchmarks_user_proto_date ON benchmarks(user_id, protocol, local_date);
CREATE INDEX IF NOT EXISTS push_subscriptions_user ON push_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS foods_created_by ON foods(created_by);
CREATE INDEX IF NOT EXISTS foods_review_status_shared ON foods(review_status) WHERE owner_user_id IS NULL;
CREATE INDEX IF NOT EXISTS exercises_owner ON exercises(owner_user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_at ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS auth_codes_expires_at ON auth_codes(expires_at);

-- Amplía los slots permitidos en reminder_logs para push contextuales (F5a).
CREATE TABLE reminder_logs_new (
  user_id TEXT NOT NULL REFERENCES users(id),
  local_date TEXT NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('desayuno','comida','cena','cierre_dia','tdee_viernes')),
  sent_at TEXT NOT NULL,
  PRIMARY KEY (user_id, local_date, slot)
);
INSERT INTO reminder_logs_new (user_id, local_date, slot, sent_at)
  SELECT user_id, local_date, slot, sent_at FROM reminder_logs;
DROP TABLE reminder_logs;
ALTER TABLE reminder_logs_new RENAME TO reminder_logs;
