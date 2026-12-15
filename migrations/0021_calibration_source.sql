-- Calibración de porciones separada por origen: la IA se equivoca distinto con foto que con texto/voz.
-- 'all' combina ambos y sirve de respaldo mientras un origen junta pocas muestras.
-- La tabla es derivada (se recalcula cada noche); los factores actuales se conservan como 'all'.
CREATE TABLE portion_calibration_new (
  user_id TEXT NOT NULL,
  food_id TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'all' CHECK (source IN ('photo', 'text', 'all')),
  factor REAL NOT NULL,
  samples INTEGER NOT NULL,
  PRIMARY KEY (user_id, food_id, source)
);
INSERT INTO portion_calibration_new (user_id, food_id, source, factor, samples)
  SELECT user_id, food_id, 'all', factor, samples FROM portion_calibration;
DROP TABLE portion_calibration;
ALTER TABLE portion_calibration_new RENAME TO portion_calibration;

-- Factor que se aplicó al proponer los gramos (NULL = sin calibrar). Permite descartar como muestra
-- las aceptaciones sin editar, que solo repetirían el factor vigente.
ALTER TABLE meal_items ADD COLUMN cal_factor REAL;
