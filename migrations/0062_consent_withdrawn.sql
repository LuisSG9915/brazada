-- Permiso de salud que la persona retiró (su `health_consent_at` de entonces). Un teléfono atrasado reenvía el perfil
-- completo con ese valor: sin esto, el permiso retirado volvería a quedar activo.
ALTER TABLE profiles ADD COLUMN consent_withdrawn_at TEXT;
