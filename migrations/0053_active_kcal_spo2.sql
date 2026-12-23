-- Kcal activas del día según el reloj (tabla propia: una fila de bienestar contaría como check-in).
CREATE TABLE daily_energy (
  user_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  active_kcal REAL NOT NULL,
  source TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, local_date)
);

-- SpO₂ media de la noche (%).
ALTER TABLE wellness ADD COLUMN spo2_pct REAL;
