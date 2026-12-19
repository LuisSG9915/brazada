-- Medidas corporales además de peso y cintura (cm). Opcionales: cada registro lleva las que la persona quiera.
ALTER TABLE body_metrics ADD COLUMN hip_cm REAL;
ALTER TABLE body_metrics ADD COLUMN chest_cm REAL;
ALTER TABLE body_metrics ADD COLUMN arm_cm REAL;
ALTER TABLE body_metrics ADD COLUMN thigh_cm REAL;
