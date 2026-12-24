# Peso inicial estimado en ejercicios de pesas

Aprobado el 2026-12-23. Reemplaza, en `2026-12-10-perfil-entrenamiento-design.md`, la regla
"sin historial de un ejercicio: sin peso propuesto".

## Intención

Que la persona no tenga que adivinar con cuánto empezar un ejercicio con carga que no ha registrado.

## Comportamiento

- Con registro del ejercicio en las últimas 8 semanas manda la progresión actual, sin cambios.
- Sin registro reciente, en este orden:
  1. último peso del mismo ejercicio, más antiguo que 8 semanas, reducido;
  2. ejercicios parecidos registrados, convertidos al ejercicio nuevo;
  3. peso corporal, sexo, experiencia y tipo de ejercicio. Sin peso corporal no hay número.
- La estimación es conservadora: se redondea hacia abajo a un peso que exista y baja más con molestias,
  mal descanso o descarga.
- Se muestra como estimación, nunca como dato: «Empieza con ~12 kg · estimado. Si te sobran más de
  4 repeticiones, sube». Mancuernas: «cada una». Barra: total con barra.
- Aparece en la sugerencia y ya escrita en el reproductor; siempre se puede editar.
- Sin número en peso corporal, ligas, planchas, estiramientos ni ejercicios sin referencia confiable.

## No debe pasar

- Que una estimación se presente como progreso o como marca de la persona.
- Que la IA invente el peso: lo calcula la app.
- Que una estimación entre al historial sin que la persona guarde la serie.

## Enfoques

- **Peso estimado (elegido):** da un número desde la primera serie; es menos preciso.
- **Serie de prueba:** más precisa, pero más lenta y sin número de entrada.
- **Dejarlo vacío (como estaba):** no inventa nada, pero no ayuda a empezar.

## A criterio de quien implementa

Las proporciones por ejercicio, los factores de reducción y la forma de guardar la marca de «estimado».
Las proporciones son una guía propia y prudente, no una tabla validada.
