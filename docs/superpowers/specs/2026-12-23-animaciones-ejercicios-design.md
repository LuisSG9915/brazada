# Animaciones propias de ejercicios: diseño

Aprobado el 2026-12-23, después de una prueba con tres movimientos.

## Intención

Con dos fotos no se entiende el movimiento. Se muestra completo, con dibujos hechos con código: sin licencias, sin descargar video y sin conexión.

## Enfoques

1. **Animaciones propias (elegido).** Ligeras y con el estilo de la app. A cambio, cada movimiento se define y se revisa a mano, y son ilustraciones simples.
2. **MoveKit.** Pago único y aspecto 3D; pocos estiramientos.
3. **ExerciseDB o wger.** Términos que impiden guardar los archivos, o cobertura escasa.

## Qué se construye

- Un maniquí de perfil con huesos de largo fijo. La postura es función del tiempo.
- Primera tanda, 24 ejercicios:
  - Pierna y cadera: `fx_Bodyweight_Squat`, `ex_sentadilla`, `ex_sentadilla_goblet`, `fx_Dumbbell_Squat`, `ex_zancadas`, `ex_peso_muerto_rumano`, `fx_Stiff-Legged_Dumbbell_Deadlift`, `ex_hip_thrust`, `fx_Butt_Lift_Bridge`, `fx_Single_Leg_Glute_Bridge`, `fx_Hip_Lift_with_Band`, `fx_Glute_Kickback`, `ex_pantorrilla`.
  - Empuje y jalón: `ex_lagartijas`, `ex_press_banca`, `ex_ext_triceps`, `ex_remo_barra`, `ex_remo_mancuerna`, `ex_jalon_pecho`, `ex_dominadas`.
  - Core: `ex_plancha`, `ex_bird_dog`, `fx_Dead_Bug`, `ex_superman`.
- La animación reemplaza las fotos en ficha, sesión, sugerencia, registro y reproductor. Las miniaturas de las listas siguen con foto.
- Bucle con «Pausar» y «Lento», músculo resaltado y texto de cada fase. La ficha tiene «Ver fotos».
- El reproductor la detiene al pausar la rutina.
- Con movimiento reducido empieza quieta y se reproduce al tocarla.
- Un ejercicio sin animación conserva sus fotos.

## Límites

- Funciona sin conexión una vez actualizada la app.
- Sin dependencias nuevas ni cambios en la base de datos.
- Las posturas siguen los pasos escritos en `src/shared/exercise-howto.ts`.
- No se despliega hasta que el usuario apruebe la página con los 24. El que no convenza se queda con fotos.
- No sustituye la revisión de un entrenador.

## Fuera de esta tanda

Movimientos que piden vista de frente, pelota, balón medicinal, el resto de kettlebell y los demás ejercicios del catálogo.
