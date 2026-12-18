-- Ánimo diario que reporta la persona (no lo mide el reloj): 1 = muy mal … 5 = muy bien, con nota opcional.
ALTER TABLE wellness ADD COLUMN mood INTEGER;
ALTER TABLE wellness ADD COLUMN mood_note TEXT;
