-- Alimentos con código de barras compartidos tras revisión, y origen de la porción.
ALTER TABLE foods ADD COLUMN created_by TEXT;
ALTER TABLE foods ADD COLUMN review_status TEXT CHECK (review_status IN ('pendiente','aprobado','oculto'));
ALTER TABLE foods ADD COLUMN reviewed_by TEXT;
ALTER TABLE foods ADD COLUMN reviewed_at TEXT;
ALTER TABLE foods ADD COLUMN label_photo_key TEXT;
ALTER TABLE foods ADD COLUMN portion_source TEXT CHECK (portion_source IN ('etiqueta','off','ia','usuario'));

-- Un solo alimento compartido por código, en cualquier estado de revisión.
CREATE UNIQUE INDEX foods_barcode_shared ON foods(barcode) WHERE owner_user_id IS NULL AND barcode IS NOT NULL;
