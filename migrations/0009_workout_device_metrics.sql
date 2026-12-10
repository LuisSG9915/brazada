-- Datos del reloj (p. ej. resumen de Huawei Health leído de una captura).
ALTER TABLE workouts ADD COLUMN activity TEXT;        -- caminata, carrera, bici, natacion, fuerza, otro
ALTER TABLE workouts ADD COLUMN max_hr INTEGER;
ALTER TABLE workouts ADD COLUMN steps INTEGER;
ALTER TABLE workouts ADD COLUMN avg_cadence_spm INTEGER;
ALTER TABLE workouts ADD COLUMN ascent_m REAL;
ALTER TABLE workouts ADD COLUMN descent_m REAL;
ALTER TABLE workouts ADD COLUMN aerobic_te REAL;      -- efecto de entrenamiento aeróbico (0–5)
ALTER TABLE workouts ADD COLUMN anaerobic_te REAL;    -- efecto de entrenamiento anaeróbico (0–5)
ALTER TABLE workouts ADD COLUMN vo2max REAL;
ALTER TABLE workouts ADD COLUMN recovery_h REAL;
ALTER TABLE workouts ADD COLUMN hr_zones TEXT;        -- JSON [z1..z5] en minutos, de menor a mayor intensidad
