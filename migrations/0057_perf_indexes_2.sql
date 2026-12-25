-- Índices para GC de fotos en R2 (evita full table scan en meals y foods) y retos WebAuthn.
CREATE INDEX IF NOT EXISTS idx_meals_photo_key ON meals(photo_key) WHERE photo_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_foods_label_photo_key ON foods(label_photo_key) WHERE label_photo_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_webauthn_challenges_login ON webauthn_challenges(kind, expires_at, ip_hash);
CREATE INDEX IF NOT EXISTS idx_webauthn_challenges_expires ON webauthn_challenges(expires_at);
-- Eliminar índice duplicado sobre exercises(owner_user_id) (exercises_owner ya existe desde 0016).
DROP INDEX IF EXISTS idx_exercises_owner;
