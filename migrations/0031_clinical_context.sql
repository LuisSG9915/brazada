-- Contexto clínico opcional del perfil: alergias y condiciones como JSON de claves, medicamentos en texto libre.
ALTER TABLE profiles ADD COLUMN allergies TEXT;
ALTER TABLE profiles ADD COLUMN conditions TEXT;
ALTER TABLE profiles ADD COLUMN medications TEXT;
