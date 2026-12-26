-- Rutinas propias. `exercises` es JSON: [{exercise_id, name, sets, reps, rest_s, superset_next?}] en el orden en que se hacen.
CREATE TABLE routines (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  exercises TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  synced_at TEXT
);
CREATE INDEX idx_routines_user_synced ON routines(user_id, synced_at);

-- Nombre de la rutina con que se hizo el entreno. Copia: renombrar la rutina no cambia el historial.
ALTER TABLE workouts ADD COLUMN title TEXT;
