-- Hora de dormir y de despertar ("HH:MM" local) para el registro de sueño.
ALTER TABLE wellness ADD COLUMN bed_time TEXT;
ALTER TABLE wellness ADD COLUMN wake_time TEXT;
