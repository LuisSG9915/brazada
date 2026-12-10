-- Preferencias de recordatorios de comidas y bitácora de envíos diarios.
CREATE TABLE meal_reminders (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  enabled INTEGER NOT NULL DEFAULT 1,
  desayuno_time TEXT DEFAULT '11:00',
  comida_time TEXT DEFAULT '16:00',
  cena_time TEXT DEFAULT '21:30',
  updated_at TEXT NOT NULL
);

CREATE TABLE reminder_logs (
  user_id TEXT NOT NULL REFERENCES users(id),
  local_date TEXT NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('desayuno','comida','cena')),
  sent_at TEXT NOT NULL,
  PRIMARY KEY (user_id, local_date, slot)
);
