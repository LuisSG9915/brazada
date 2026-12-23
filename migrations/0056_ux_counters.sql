-- Conteos de uso (solo de quien aceptó). Sin cuenta, dispositivo ni hora: cuántas veces pasó algo en una semana.
-- `week` es el lunes de la semana en UTC: con el día exacto, un conteo de 1 podría cruzarse con otras tablas.
CREATE TABLE ux_counters (
  week TEXT NOT NULL,
  event TEXT NOT NULL,
  bucket TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (week, event, bucket)
);
