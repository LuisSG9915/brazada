-- Los platillos calculados con recetas estándar son estimaciones de cocina casera, no datos verificados.
UPDATE foods SET verified = 0 WHERE source_ref LIKE 'receta:%' AND verified <> 0;
