# Perfil de entrenamiento: actividades, equipo, semana y progresión

Fecha: 2026-12-10 · Estado: propuesta para aprobación (entrenador por día, acordado)

## Por qué

Las sugerencias de entreno (`/entreno/sugerido`) hoy no saben nada de la persona:

- el equipo de natación se marca cada vez y por defecto trae aletas, pull buoy y snorkel, aunque no los tenga;
- en ejercicios se elige un solo "lugar" (casa, ligas, mancuernas…) en vez de lo que realmente tiene;
- el modo automático elige natación / ejercicios / descanso solo por lo que hizo ayer y su estado, sin saber
  qué días nada, cuáles va al gimnasio y cuáles está libre;
- no sugiere caminata;
- cada sugerencia empieza de cero: no recuerda que la semana pasada hizo 3×10 con 8 kg.

Se quiere que cada usuario declare **una vez** (al crear la cuenta, editable después) qué actividades hace,
con qué equipo, si tiene entrenador y cómo es su semana, y que las sugerencias usen eso para ejercitar todo
el cuerpo y progresar con base en lo que realmente registró. No todas las personas nadan ni van al gimnasio.

## Metas

1. **Perfil de entrenamiento** por usuario:
   - **Actividades que hace** (cada una opcional): natación, gimnasio, ejercicios en casa, caminata.
   - **Por actividad**:
     - natación: **se asume que la alberca tiene todo** (aletas, paletas, pull buoy, snorkel, tabla); no se pregunta;
     - gimnasio: **se asume que tiene todo** (ver "Decisiones tras la revisión"); no se pregunta;
     - casa: **sí se pregunta**, con chips grandes de un toque: ligas, mancuernas, kettlebell, pelota, tapete,
       "nada, solo mi cuerpo" (el peso corporal siempre cuenta);
     - caminata: sin equipo.
   - **Semana**: cada día (lun–dom) tiene una actividad de las marcadas o "descanso", los minutos disponibles y,
     si es natación o gimnasio, si ese día hay entrenador (p. ej. lun y mié con entrenador, vie sin).
     Solo aparecen como opción las actividades marcadas.
   - **Objetivo**: el `goal` que ya existe en `profiles` (perder, mantener, recomposición, ganar, rendimiento).
     No se crea un objetivo nuevo.
2. **Bienvenida en 3 pasos** tras el login cuando el usuario no tiene perfil de entrenamiento:
   (1) actividades, (2) equipo de casa (solo si marcó casa), (3) semana (con entrenador por día). Debe poder
   llenarse en menos de un minuto. Para alberca y gimnasio solo se muestra una línea tocable
   "Suponemos que tu alberca tiene aletas, paletas, pull buoy, snorkel y tabla. ¿Falta algo?" que despliega los
   chips ya marcados para quitar lo que falte. Se puede saltar. Aparece también una vez a los
   usuarios existentes. El mismo formulario vive en Perfil, en una sección "Entrenamiento", para editarlo.
3. **Las sugerencias usan el perfil**:
   - el tipo del día sale del horario (natación, gimnasio, casa, caminata, descanso), no solo de "ayer";
     el estado del día (sueño, Hooper, dolor) puede seguir mandando a descanso como hoy;
   - el equipo sale del perfil: no se proponen bloques ni ejercicios con equipo que no tiene;
   - **"No tengo esto"**: junto al equipo de cada bloque o ejercicio sugerido hay un botón que lo quita del perfil
     (del lugar correspondiente) y rehace la sugerencia al momento. Así el perfil se afina con el uso;
     desaparecen los chips de equipo y lugar de la pantalla de sugerencia
     (si no hay perfil, la pantalla se comporta como hoy);
   - la duración sale de los minutos del día;
   - el objetivo cambia el tipo de trabajo (ver "Objetivo → sugerencia");
   - la persona puede pedir otra actividad ese día; solo se ofrecen las que marcó, más descanso.
4. **Días marcados con entrenador** (natación o gimnasio, por día): no se arma rutina; se muestra un **enfoque del día**
   ("hoy cuida el hombro", "hoy puedes apretar", "hoy suave") derivado del estado y la semana, y un acceso a
   registrar el entreno. Sin entrenador, se arma la rutina completa.
5. **Caminata como sugerencia**: tiempo, distancia aproximada y ritmo (suave / ligero / rápido).
   Ya se puede registrar (`workouts.kind='other'`, `activity='caminata'`); falta sugerirla.
6. **Progresión con datos reales**:
   - gimnasio y casa: doble progresión por ejercicio, con lo registrado en `gym_sets` (reps, peso, RIR):
     si en la última vez completó todas las series en el rango objetivo con el RIR previsto o más, sube reps;
     al llegar al tope del rango, sube peso al siguiente incremento y vuelve al inicio del rango; si no las
     completó, repite; si el estado del día es malo, no sube. La sugerencia muestra el **peso propuesto**
     y la razón en una línea ("la vez pasada 3×12 con 8 kg y te sobraron 3 → 10 kg");
   - peso corporal: sube reps (y después una variante más difícil si el catálogo la tiene);
   - caminata: sube minutos poco a poco (≈10 % por semana como tope) si las anteriores se completaron con RPE
     moderado;
   - natación sin entrenador: sube volumen total (≈5–10 %) si la última sesión sin entrenador se completó
     con RPE ≤ al objetivo.
   - Sin historial de un ejercicio: rango inicial según objetivo, sin peso propuesto (la persona lo elige).
7. **Orden de la semana como sugerencia**: si mañana toca natación, la sugerencia de hoy evita cargar hombro y
   espalda y lo dice ("mañana nadas: hoy piernas y core"). Es solo un texto; no cambia el horario.
   Si la semana no tiene ningún día de descanso, se avisa una vez en Perfil.
8. **Hoy** muestra qué toca según el horario ("Hoy: natación · con entrenador · 60 min").

## Objetivo → sugerencia

| Objetivo | Días libres / casa / gimnasio | Caminata |
|---|---|---|
| perder | circuitos de cuerpo completo, descansos cortos, 12–15 reps | más frecuente y más larga |
| mantener | cuerpo completo balanceado, 8–12 reps | moderada |
| recomposición | fuerza, 6–10 reps, más series, peso progresivo | moderada |
| ganar | fuerza/hipertrofia, 6–12 reps, más series | corta, suave |
| rendimiento | fuerza complementaria a natación (espalda, core, piernas), potencia | suave, recuperación |

Los rangos exactos son del constructor; lo acordado es que el objetivo del perfil manda.

## No-metas

- **Mapa interactivo del cuerpo** (músculos trabajados en el día): siguiente pieza, diseño aparte.
- **Regla de prevención de hombro** (incluirla ~2 veces por semana): siguiente pieza.
- Varios gimnasios o varias albercas con equipo distinto.
- Cambiar el horario automáticamente; las recomendaciones de orden solo se sugieren.
- Editar el perfil de entrenamiento sin conexión (igual que los ajustes de recordatorios).
- Un objetivo de entrenamiento separado del objetivo del perfil.

## Anti-metas (sería un fracaso aunque funcione)

- Pedir que llene listas de equipo de lugares que no controla (alberca, gimnasio).

- Que siga sugiriendo equipo que la persona dijo no tener, o actividades que no marcó.
- Que la progresión invente subidas sin datos o suba aunque la persona no completó lo anterior.
- Que el asistente de bienvenida sea obligatorio o largo: tiene que poder saltarse y llenarse en menos de un minuto.
- Que en un día con entrenador la app compita con el entrenador armando una rutina.

## Enfoques considerados

- **A. Bienvenida en 3 pasos + sección en Perfil (elegido).** Cumple "al crear un usuario debe especificar"
  y las sugerencias salen bien desde el primer día. Cuesta una pantalla nueva.
- B. Solo sección en Perfil + aviso en Hoy. Menos trabajo, pero un usuario nuevo puede ignorarlo y recibir
  sugerencias genéricas.
- C. Preguntar equipo en la pantalla de sugerencia. Descartado: es justo lo que hoy molesta.

## Decisiones técnicas (tomadas por mí, corregibles)

- **Tabla nueva** `training_profiles` (migración `0011`), una fila por usuario, separada de `profiles`
  (que sincroniza datos de comida). Columnas JSON: `activities`, `equipment` (por actividad),
  `week` (7 entradas `{activity|'descanso', minutes, coach}`), más `onboarding_state`
  (`pending` | `done` | `skipped`) y `updated_at`.
- **API REST** `GET/PUT /api/training-profile` validada con zod, como `/api/push/settings`; no entra a la cola
  de sincronización. El cliente guarda la última copia leída para mostrar el plan en Hoy sin conexión.
- **Formulario único** (`TrainingProfileForm`) usado por la bienvenida (por pasos) y por Perfil (completo).
- **Bienvenida**: ruta `/bienvenida`; tras el login, si `onboarding_state = 'pending'` (o no hay fila), se
  redirige ahí. Saltar guarda `skipped` y no vuelve a aparecer solo.
- **Equipo → catálogo**: el `place` de cada ejercicio es el equipo que necesita
  (`casa` = peso corporal, `ligas`, `mancuernas`, `kettlebell`, `pelota`, `gimnasio` = barra/máquinas).
  En casa se permiten `casa` + lo marcado; en gimnasio se permite lo marcado + `gimnasio`.
- **Sugerencias**: `loadSuggestionContext` carga el perfil de entrenamiento, el día de la semana y el de mañana,
  y el historial por ejercicio (últimas series en `gym_sets`), caminatas y natación. `SuggestedWorkout.kind`
  suma `'walk'` y `'coach'`; `SuggestedGymExercise` suma `weight_kg` y `progression_note`.
  `duration_min` deja de ser 30|45|60 fijo: acepta los minutos del día (15–120, pasos de 15).

## Decisiones tras la revisión (mías, corregibles)

- **Con qué se compara la progresión**: con lo registrado contra el rango del objetivo, sin enlazar el entreno a
  la sugerencia (no se toca la tabla sincronizada `workouts` para eso). Gimnasio/casa: si todas las series
  llegaron al tope del rango y el RIR es ≥ al previsto, sube; si falta el RIR, sube solo si todas llegaron al
  tope del rango; si no, repite. Caminata: compara con la duración de las últimas caminatas; sin RPE cuenta
  como moderada si se completó. Natación: compara con el volumen de la última sesión sin entrenador, sin
  importar el enfoque.
- **Equipo de gimnasio**: lista `barra y discos`, `máquinas`, `poleas`, `mancuernas`, `kettlebell`, `ligas`,
  `pelota`. La migración re-etiqueta los 21 ejercicios `gimnasio` con `barra`, `maquinas` o `poleas`, y el
  filtro deja de permitir `gimnasio` siempre.
- **IA**: sigue eligiendo ejercicios y bloques; después el código filtra por equipo y calcula `weight_kg`,
  `progression_note` y la nota de mañana. Caminata y días con entrenador son deterministas, sin IA.
- **Casa vs gimnasio en el historial**: se agrega el valor `casa` a `workouts.activity` (además de `fuerza`, que
  pasa a significar gimnasio). Hoy marca el día como hecho si hay un entreno de la actividad que tocaba.
- **Sugerencia del día al cambiar el perfil**: si no se aceptó, se regenera al abrirla; si ya se aceptó, se queda.

## Lo que queda al constructor

- Rangos de reps/series/descansos por objetivo y la fórmula de escalado de duración en ejercicios.
- Incrementos de peso (mancuerna/kettlebell vs barra) y redondeo.
- Texto exacto del enfoque del día con entrenador y de las recomendaciones de orden.
- Ejercicios de catálogo nuevos para casa si el catálogo actual (9 peso corporal, 8 mancuernas, 2 ligas,
  2 kettlebell, 0 pelota) no alcanza para cuerpo completo con el equipo típico.
- Diseño visual de la bienvenida y de la sección en Perfil, siguiendo los estilos actuales.
