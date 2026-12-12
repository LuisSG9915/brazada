-- Fases de sueño del reloj (Health Connect): minutos por fase, despertares y segmentos para el hipnograma.
ALTER TABLE wellness ADD COLUMN deep_min INTEGER;
ALTER TABLE wellness ADD COLUMN rem_min INTEGER;
ALTER TABLE wellness ADD COLUMN light_min INTEGER;
ALTER TABLE wellness ADD COLUMN awake_min INTEGER;
ALTER TABLE wellness ADD COLUMN awakenings INTEGER;
-- JSON: [["deep","2026-12-09T05:40:00Z","2026-12-09T06:10:00Z"], ...]
ALTER TABLE wellness ADD COLUMN sleep_stages TEXT;
