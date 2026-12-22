-- Programas para principiantes sobre los planes: qué programa es y qué días de la semana ('135' = lunes, miércoles y viernes).
ALTER TABLE plans ADD COLUMN program TEXT;
ALTER TABLE plans ADD COLUMN program_days TEXT;

-- Recordatorio de entreno: solo sale los días con entreno planeado. NULL = apagado.
ALTER TABLE meal_reminders ADD COLUMN entreno_time TEXT;

-- SQLite no permite ampliar un CHECK: se rehace la bitácora con el slot 'entreno'.
CREATE TABLE reminder_logs_new (
  user_id TEXT NOT NULL REFERENCES users(id),
  local_date TEXT NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('desayuno','comida','cena','cierre_dia','tdee_viernes','entreno')),
  sent_at TEXT NOT NULL,
  PRIMARY KEY (user_id, local_date, slot)
);
INSERT INTO reminder_logs_new (user_id, local_date, slot, sent_at)
  SELECT user_id, local_date, slot, sent_at FROM reminder_logs;
DROP TABLE reminder_logs;
ALTER TABLE reminder_logs_new RENAME TO reminder_logs;

-- Ejercicios previos a la primera dominada.
INSERT INTO exercises (id, owner_user_id, name, muscle_groups, place, images) VALUES ('ex_colgarse', NULL, 'Colgarse de la barra', '["espalda","antebrazo"]', 'maquinas', '[]');
INSERT INTO exercises (id, owner_user_id, name, muscle_groups, place, images) VALUES ('ex_dominada_escapular', NULL, 'Dominada escapular', '["espalda","trapecio"]', 'maquinas', '[]');
INSERT INTO exercises (id, owner_user_id, name, muscle_groups, place, images) VALUES ('ex_remo_invertido', NULL, 'Remo invertido', '["espalda","bíceps"]', 'maquinas', '[]');
INSERT INTO exercises (id, owner_user_id, name, muscle_groups, place, images) VALUES ('ex_dominada_negativa', NULL, 'Dominada negativa', '["espalda","bíceps"]', 'maquinas', '[]');
