-- Consentimiento expreso para tratar datos sensibles de salud (ciclo, ánimo, peso, Health Connect).
ALTER TABLE profiles ADD COLUMN health_consent_at TEXT;
ALTER TABLE profiles ADD COLUMN health_consent_version TEXT;
