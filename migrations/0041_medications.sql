-- Medicamentos y suplementos propios (datos de salud: exigen consentimiento y 18+ en el servidor) y su registro diario de «tomado».
CREATE TABLE medications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  dose TEXT CHECK (dose IS NULL OR length(dose) <= 60),
  kind TEXT NOT NULL CHECK (kind IN ('medicamento', 'suplemento')),
  time_hhmm TEXT CHECK (time_hhmm IS NULL OR time_hhmm GLOB '[0-2][0-9]:[0-5][0-9]'),
  status TEXT NOT NULL DEFAULT 'activo' CHECK (status IN ('activo', 'archivado')),
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  synced_at TEXT
);
CREATE INDEX medications_sync ON medications(user_id, synced_at);

-- Una fila por medicamento y día; el id es `${medication_id}_${local_date}` para que dos dispositivos converjan por LWW.
CREATE TABLE medication_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  medication_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  taken_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  synced_at TEXT
);
CREATE INDEX medication_logs_user_date ON medication_logs(user_id, local_date);
CREATE INDEX medication_logs_sync ON medication_logs(user_id, synced_at);
CREATE UNIQUE INDEX medication_logs_unique ON medication_logs(user_id, medication_id, local_date);
