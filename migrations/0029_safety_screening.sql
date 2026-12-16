-- Seguridad clínica: resultado del cribado SCOFF (solo positivo/negativo, no las respuestas),
-- fecha del cribado y aceptación del aviso de salud.
ALTER TABLE profiles ADD COLUMN ed_screen_positive INTEGER;
ALTER TABLE profiles ADD COLUMN ed_screen_at TEXT;
ALTER TABLE profiles ADD COLUMN health_disclaimer_at TEXT;
