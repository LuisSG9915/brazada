-- NULL = la zona de la cuenta sigue siendo el valor por omisión; ningún dispositivo la ha confirmado.
ALTER TABLE users ADD COLUMN tz_updated_at TEXT;
