-- Id del entreno del reloj que se unió a este. Permite copiar lo que el reloj manda después de unirlos.
-- Las uniones anteriores quedan en NULL: no se distinguen de un entreno del reloj que la persona quitó.
ALTER TABLE workouts ADD COLUMN watch_id TEXT;
CREATE INDEX idx_workouts_watch ON workouts(user_id, watch_id) WHERE watch_id IS NOT NULL;
