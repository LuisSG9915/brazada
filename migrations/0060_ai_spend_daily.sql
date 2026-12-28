-- Gasto estimado en IA de toda la app por día (UTC), para el tope global. Sin cuenta: borrar una cuenta no lo descuenta.
CREATE TABLE ai_spend_daily (
  day TEXT PRIMARY KEY,
  cost_usd REAL NOT NULL DEFAULT 0,
  runs INTEGER NOT NULL DEFAULT 0
);
