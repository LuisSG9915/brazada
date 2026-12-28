-- Valores sueltos de la app. `sync_epoch` se cambia tras restaurar la base: los teléfonos vuelven a mandar lo que tienen.
CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO app_meta (key, value) VALUES ('sync_epoch', '1');

-- Códigos de acceso fallidos por correo e IP (solo su huella): quien prueba códigos ajenos se bloquea a sí mismo.
CREATE TABLE auth_failures (
  key TEXT NOT NULL,
  code_key TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX auth_failures_idx ON auth_failures (key, created_at);

-- Datos del reloj que la persona escribió o borró a mano (separados por comas): la ingesta no los toca y sí actualiza los
-- demás. NULL = fila anterior a esta versión, con la regla de antes.
ALTER TABLE wellness ADD COLUMN manual_cols TEXT;

-- «Restablecer» una porción calibrada: el recálculo de cada noche solo mira comidas posteriores.
CREATE TABLE calibration_resets (
  user_id TEXT NOT NULL,
  food_id TEXT NOT NULL,
  reset_at TEXT NOT NULL,
  PRIMARY KEY (user_id, food_id)
);

-- Con 58 g de proteína por 100 g no es aislada (esas pasan de 85): el nombre hacía creer otra cosa.
UPDATE foods SET name_es = 'Proteína whey en polvo', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE id = 'usda_173177';
