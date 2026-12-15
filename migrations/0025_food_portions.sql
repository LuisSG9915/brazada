-- Medidas caseras adicionales por alimento (además de foods.default_portion_g / portion_label).
-- Son estimaciones de cocina casera, no datos medidos. Datos globales de catálogo, no de usuario.
CREATE TABLE food_portions (
  food_id TEXT NOT NULL REFERENCES foods(id),
  label   TEXT NOT NULL,
  grams   REAL NOT NULL CHECK (grams > 0),
  sort    INTEGER NOT NULL,
  PRIMARY KEY (food_id, label)
);

-- Se omite la medida cuya etiqueta ya es la porción por defecto del alimento
-- (crema, aceites, aguas frescas y chilaquiles ya traen la suya) o una fracción que el editor
-- ya ofrece (½ taza de arroz, cuya porción es 1 taza). En caldos, fideo y pozole
-- la porción por defecto es "1 plato", así que la medida mayor se llama "1 plato grande".
INSERT INTO food_portions (food_id, label, grams, sort) VALUES
  ('usda_168878',  '1 cucharada', 12, 1),
  ('usda_2709085', '1 cucharada', 12, 1),
  ('usda_173735',  '1 cucharada', 15, 1), ('usda_173735',  '1 plato', 250, 2),
  ('usda_175200',  '1 cucharada', 15, 1), ('usda_175200',  '1 plato', 250, 2),
  ('usda_2707396', '1 cucharada', 17, 1),
  ('usda_2707135', '1 plato grande', 350, 1),
  ('usda_2707128', '1 plato grande', 350, 1),
  ('usda_2709161', '1 plato grande', 350, 1),
  ('usda_2707129', '1 plato grande', 500, 1),
  ('usda_171706',  '1 rebanada', 20, 1), ('usda_171706',  '1/2 pieza', 100, 2),
  ('usda_2705614', '1 cucharadita', 5, 1),
  ('usda_171411',  '1 cucharadita', 5, 1),
  ('usda_171413',  '1 cucharadita', 5, 1),
  ('usda_172336',  '1 cucharadita', 5, 1),
  ('usda_2710569', '1 litro', 1000, 1),
  ('usda_2710602', '1 litro', 1000, 1);
