-- Registro de alimentos ya indexados en Vectorize (FOODS_INDEX) para el backfill incremental.
-- Tabla aparte para no disparar el trigger foods_au (reindexado FTS) al marcar embeddings.
CREATE TABLE IF NOT EXISTS food_embeddings (
  food_id TEXT PRIMARY KEY,
  embedded_at TEXT NOT NULL
);
