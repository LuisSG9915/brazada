# Auditoría del módulo de ejercicio

Fecha: 2026-12-25. Segunda auditoría, sobre el commit `31e0640`. No se cambió código de la app.

## Conclusión

El reproductor ya es bueno: ritmo, voz, descansos, superseries y cambio de ejercicio funcionan. Lo que hoy quita las ganas
de volver está alrededor: el avance se puede perder, la recomendación se equivoca aunque la persona cumpla, y nadie puede
usar ni repetir su propia rutina.

## Cómo se revisó

- Recorrido en la app local a 375×812, con cuenta nueva, base de datos aparte y sin IA remota.
- Cuatro revisiones de código por tramo: qué me toca, entrenar, registrar y explorar.
- Comprobación de las fallas de severidad alta, con esta marca:
  - **App:** vista en la app local.
  - **Script:** ejecutada en una comprobación propia de la función.
  - **Código:** confirmada al leer el código, sin ejecutarla de nuevo.
  - **Revisión:** la reportó una revisión y no se volvió a comprobar.

Tamaño (columna «Esf.»): S, cambio acotado; M, varios archivos o reglas; L, pantalla o entidad nueva.

## Estado

**Corregidos y publicados el 2026-12-27 (`c77074e`):** 2.9 a 2.13. Reglas en
`docs/superpowers/specs/2026-12-27-recomendacion-pendientes-design.md`.

**Bloque 1, publicado el 2026-12-25:** 1.1 a 1.6, 1.8, 2.1, 2.8 y 3.5. También el doble guardado en la rutina guiada, el encabezado
que iba una serie atrás y las series viejas que se mostraban como «null».

**Bloque 2, publicado el 2026-12-25:** 2.2 a 2.7. Reglas que quedaron:

- La progresión vive en `src/shared/gym-progression.ts` y es la misma en el servidor y en el teléfono, con o sin semana configurada.
  Sin semana, solo cambia los ejercicios registrados en las últimas 8 semanas.
- Preventivos y core: 12 a 15 repeticiones con reserva 3. Aislamiento: 10 a 15. Compuestos: el rango del objetivo.
- Si el siguiente peso quedaría lejos, primero sube repeticiones, hasta 25.
- Atascarse de verdad baja 10 %. Solo si vuelve a pasar cambia a una variante parecida, durante 6 semanas.
- La semana de descarga no se acumula, y al terminar se retoma el peso anterior.
- Rutina sin aceptar: se rehace si cambia el dolor, el sueño o el cansancio, o si algún límite se endurece. Aceptada: avisa y marca
  lo que no conviene.

**Bloque 3, publicado el 2026-12-25:** 3.1 a 3.4, con la migración `0058_routines.sql`. Reglas que quedaron:

- Repetir usa los ejercicios y las series de ese entreno, con el peso y las repeticiones de la última vez de cada uno. No sube el peso solo.
- Una rutina propia guarda series, repeticiones, descanso y superseries, no pesos: salen del historial al empezar.
- Lo que hoy no conviene se avisa y la persona decide. Nada se quita en silencio.
- `workouts.title` guarda el nombre de la rutina; las notas quedan para la persona.
- Corregir escribe solo lo que se tocó. La fecha, la duración y la distancia que vienen directo del reloj no se editan.
- Una corrección reabre las metas que dejan de cumplirse, salvo las de peso y medidas, y rehace la rutina sugerida sin aceptar.
- Las series agregadas no cuentan para dar por hecha la sesión de un programa.

**Bloque 4, publicado el 2026-12-26 (`1f12d15`):** semanas cumplidas, entreno en Progreso, kilos movidos, − y + en repeticiones y
preparación de plancha. Sin migración. Lo demás de la sección 4 sigue pendiente. Reglas que quedaron:

- Racha de semanas, de lunes a domingo, aparte de la diaria. La meta sale del plan, la semana del perfil, la meta semanal o 3 días.
  Cuenta días distintos con entreno; con meta semanal, entrenos.
- La semana en curso no rompe la racha. Una semana floja se perdona si no hubo otra en las 4 anteriores.
- La meta de cada semana se guarda en el teléfono (`training_week_targets`): bajarla aplica ya, subirla espera al lunes y
  cumplir la meta o terminar el programa no la cambia. No se sincroniza: en un teléfono nuevo, el pasado se mide con 3 días como máximo.
- «Esta semana» en Progreso sale del teléfono. Cada serie cuenta en su músculo principal. «Lo habitual» es el promedio de hasta 4 semanas
  completas y pide al menos 2.
- Un peso «cada una» cuenta por las dos manos, salvo los curls alternos. Récords y progresión siguen con el peso anotado.
- Una plancha da 5 segundos para colocarse, que no cuentan como trabajo.

Todos los umbrales son criterio propio y prudente, no una tabla validada.

**Bloque 5, publicado el 2026-12-26 (`c174735`):** 5.1 a 5.5 y 1.7, con la migración `0059_workout_watch_link.sql`, aplicada antes del
despliegue. No necesita otro APK. Reglas que quedaron:

- `workouts.watch_id` guarda, en el entreno de la persona, el del reloj que se le unió; `''` significa que deshizo la unión.
- Hoy e Historial preguntan «¿Es el mismo que marcó tu reloj?» si coinciden el día, el deporte y, más o menos, la duración. Nada nuevo se
  une sin un toque, y se puede deshacer en el aviso. El «no» se recuerda solo en ese teléfono.
- Al unir mandan el pulso, las calorías y demás métricas del reloj. Distancia, tiempo en movimiento y hora solo llenan huecos. Esfuerzo,
  notas y la actividad, si era «Otro», se toman solo en ese momento. Lo que el reloj manda después actualiza lo copiado, nunca lo que la
  persona corrigió. Las pesas no toman distancia.
- Pasado el aviso ya no se puede separar, y cambiar la fecha de un entreno unido se lleva también la sesión del reloj.
- Las uniones anteriores a este cambio no tienen `watch_id`: siguen sin recibir datos tardíos.
- Carrera por tramos: los vencidos se encadenan por hora. Si la app estuvo dormida se cuentan y se avisa, con «No los hice»; si se cerró,
  se pregunta «¿Seguiste corriendo?». La duración termina con la carrera.
- Mientras corre la carrera se pide a Android el mismo servicio del descanso, con lo que falta para terminarla. El cambio de cada tramo lo
  da la voz de la app; el aviso de Android suena solo al final. Falta comprobar en un teléfono bloqueado que la voz llegue a tiempo.
- El cardio de máquina abierto desde su ficha se registra en minutos. Elíptica, remo, escaladora y cuerda usan la actividad nueva `cardio`,
  con el nombre de la máquina. Sus calorías usan valores prudentes propios (MET 5, 7 y 8.5).
- Alberca: «Bloque listo» pregunta cuántas repeticiones si faltan dos o más; se puede deshacer, corregir cada bloque en el resumen y
  volver a la alberca. Con reloj de salida, «siguiente» en los audífonos solo cierra el bloque en la última repetición.

**Sección 4, publicada el 2026-12-26 (`09cc339`):** lo que no salió en los bloques 1 y 4. Sin migración ni APK. Reglas que quedaron:

- Cada cambio de fase, ejercicio o serie vuelve arriba, salvo si se está escribiendo o eligiendo.
- Registro a mano: la fila elegida queda arriba del buscador con el cursor listo, y muestra «La vez pasada» sin darla por hecha.
  «Otra serie» repite repeticiones y peso. «Quitar» se puede deshacer.
- El cardio elegido entre las pesas va en minutos. Si no hay pesas, se guarda como cardio con la suma de sus minutos.
- Plancha lateral: la meta es de cada lado y se anota el promedio de los dos. Los estiramientos y el calentamiento avisan a la mitad.
- Si el descanso venció hace más de un segundo o con la pantalla oculta, la serie espera un toque y no sale el 3-2-1.
- Marca nueva: también más repeticiones que nunca con un peso ya hecho, contra todo lo levantado con ese peso o más.
- Buscador: entiende plurales y sinónimos, y busca por músculo principal. Es el mismo en el teléfono y el servidor.
- Libras: si el último peso se anotó en libras, la progresión calcula sus escalones en libras (5, y 10 en máquinas). Lo recetado en kilos
  se lleva al múltiplo de 5 lb más cercano. La nota y el campo dicen el mismo número.
- «Empezar» en Pesas propone la sesión cuyos dos ejercicios principales llevan más tiempo sin trabajarse, y no repite la última hecha.
- En la semana de descarga, la barra ya no baja de lo que pesa vacía.
- «Travesías» solo sale para quien nada. «RIR 2» se lee «que te sobren 2», y las planchas dicen segundos.

## 1. Se pierde o se ensucia lo entrenado

| # | Qué pasa | Dónde | Arreglo | Esf. | Marca |
|---|---|---|---|---|---|
| 1.1 | En «¡Rutina terminada!», la flecha de volver borra todo sin preguntar. «Volver sin guardar» también. | `src/web/screens/ReproductorRutina.tsx:894` y `:1418` | La flecha regresa a la rutina. Descartar pide confirmación. | S | App |
| 1.2 | El avance de pesas vive en `sessionStorage`. Si Android cierra la app, vuelve a la serie 1. Se simuló con otra pestaña; falta verlo en el teléfono. | `src/web/rutina-player.ts:152` | Guardarlo en Dexie, como ya hace alberca, y mostrar «Continuar rutina · 8 de 16 series» en Hoy y Ejercicio. | M | App |
| 1.3 | Volver a tocar «Empezar rutina» tras cambiar un ejercicio puede pisar lo no guardado. | `src/web/rutina-player.ts:125`, `src/web/picked-session.ts:45` | Preguntar: continuar, guardar lo hecho o empezar de nuevo. Va con 1.2. | S | Revisión |
| 1.4 | En el registro a mano, tocar «Guardar» dos veces crea dos entrenos. También guarda series vacías, que el detalle muestra como «null». | `src/web/screens/NuevoEntreno.tsx:295` | Botón ocupado, un solo id, una transacción, y no guardar series vacías. | S | App |
| 1.5 | El registro a mano se borra al volver atrás, sin aviso ni borrador. | `src/web/screens/NuevoEntreno.tsx:126` y `:431` | Borrador en el teléfono, como en comidas. | S | App |
| 1.6 | Alberca, en bloques con reloj de salida: «Salir» dice que guarda el avance, pero el reloj sigue y suma metros no nadados. Aplica cuando hay ritmo CSS. | `src/web/screens/ReproductorPiscina.tsx:131` y `:254` | Detener el reloj al salir. Si faltan varias salidas, preguntar cuántas hizo. | S | Código |
| 1.7 | Alberca: «Bloque listo» acredita todas las repeticiones con un toque y sin deshacer. | `src/web/screens/ReproductorPiscina.tsx:416` | Ofrecer «Hice 2» o «Hice las 6», deshacer, y corregir en el resumen. | M | Código |
| 1.8 | Alberca: el guardado no es una transacción; un reintento puede duplicar el entreno. | `src/web/screens/ReproductorPiscina.tsx:292` | Misma transacción que en pesas. | S | Código |

## 2. La recomendación se equivoca

| # | Qué pasa | Dónde | Arreglo | Esf. | Marca |
|---|---|---|---|---|---|
| 2.1 | Cuenta nueva con «Ganar músculo» y «Voy al gimnasio o entreno en casa»: «Para ti» propone nadar 1,300 m con aletas. Sin semana configurada, el modo automático solo propone pesas si el último entreno fue de natación: a quien solo hace pesas nunca se las propone. | `src/shared/readiness.ts:581`, `src/web/screens/Bienvenida.tsx:170` | Usar la respuesta de la bienvenida para armar una semana inicial editable. Sin natación declarada, no sugerir alberca. | M | App |
| 2.2 | Si anotas dolor o mal sueño después de abrir la rutina, los ejercicios no cambian; solo se quitan saltos. La pantalla sí muestra el aviso nuevo, así que se contradice. | `src/worker/suggestions/suggest.ts:1038` y `:1064` | Rehacerla si cambió el estado y no se ha aceptado. Si ya se aceptó, avisar y ofrecer actualizar. | M | Código |
| 2.3 | «4 sesiones sin avanzar» sale aunque cumplas todo: en la sesión 9 u 11 según objetivo. Desde ahí cambia el ejercicio y se pierde la continuidad. | `src/shared/progression.ts:181`, `src/worker/suggestions/suggest.ts:961` | Comparar solo sesiones con el mismo peso. Antes de cambiar, bajar 10 %. Mantener la variante 4 a 6 semanas. | M | Script |
| 2.4 | Con sesiones de 30 minutos nunca se progresa: se recetan 2 series y se exigen 3 para subir. En la quinta sale el falso estancamiento. | `src/shared/progression.ts:87`, `src/shared/workout-templates.ts:545` | Dar por completa la sesión con las series que se recetaron. | S | Script |
| 2.5 | El objetivo reescribe todos los ejercicios igual: rotación externa y bird dog pasan de 3×15 suave a 4×6 casi al límite. | `src/worker/suggestions/suggest.ts:989`, `src/shared/progression.ts:9` | Separar compuestos, aislamiento y preventivos. Respetar siempre la reserva más alta. | M | Código |
| 2.6 | Si el peso fue excesivo (3×3 con meta de 8), repite el mismo peso y pide 3 repeticiones. | `src/shared/progression.ts:67` | Bajar el peso y volver al mínimo del rango, con explicación. | S | Script |
| 2.7 | A quien empieza y entrena siempre igual, en la tercera semana le dice que se está pasando y le quita 25 %. | `src/shared/readiness.ts:198` | Dividir entre las semanas reales de historial. | S | Script |
| 2.8 | Con el entreno planeado sin hacer, Hoy puede decir «Todo al día. Buen trabajo.» | `src/web/components/NextStepCard.tsx:29` | «Hoy toca: gimnasio · 60 min», con botón para empezar. | S | Script |
| 2.9 | Hoy puede decir «descanso» y Ejercicio mandar una rutina, si el plan tiene menos días que la semana del perfil. | `src/shared/plan.ts:158`, `src/worker/suggestions/suggest.ts:604` | Una sola fuente para «qué toca hoy». | M | Revisión |
| 2.10 | Alternar gimnasio y natación da pierna en todas las sesiones de pesas. | `src/worker/suggestions/suggest.ts:1184` | Protección de hombro gradual, según lo hecho en la semana. | M | Revisión |
| 2.11 | Sin IA sale siempre la misma rutina, sin sentadilla; en casa, tres ejercicios. | `src/shared/workout-templates.ts:1085` | Rotar por músculo menos trabajado y crear rutinas A y B completas. | M | Revisión |
| 2.12 | El dolor de cuello u «otro» no cambia nada. | `src/shared/readiness.ts:433` | Quitar carga sobre el cuello y bajar esfuerzo, diciéndolo. | S | Revisión |
| 2.13 | Un plan sin semana configurada sale «Libre» los 7 días y el recordatorio de entreno nunca suena. | `src/shared/plan.ts:121` y `:154` | Preguntar los días ahí mismo. | M | Revisión |

## 3. No puede ser tu rutina

| # | Falta | Hoy | Primer paso | Esf. |
|---|---|---|---|---|
| 3.1 | Repetir un entreno anterior | El historial solo ofrece «Ver series», con el título «Ejercicios» y sin el nombre de la rutina | «Repetir» en Historial y al terminar, con los mismos ejercicios y los últimos pesos | M |
| 3.2 | Crear y guardar rutinas propias | El reproductor solo acepta sesiones hechas por la app | «Mis rutinas» en Pesas y «Agregar a rutina» en la ficha | L |
| 3.3 | Corregir un entreno guardado | Solo se puede quitar completo. Un 600 kg por error queda como récord, y una meta cumplida por ese error sigue cumplida | Editar series, peso, duración y notas; volver a evaluar las metas | L |
| 3.4 | Agregar una serie o un ejercicio a media rutina | Al terminar la última serie salta al resumen | «+ Serie» en el descanso y en el resumen; después «+ Ejercicio» | M |
| 3.5 | Volver del resumen a la rutina | «Saltar» en el último ejercicio la termina, sin regreso | «Seguir entrenando» | S |

## 4. Fricciones al entrenar y al ver el avance

- **El reloj de descanso queda fuera de la vista** si bajaste para tocar «Terminé la serie». Ese botón queda bajo el borde en la primera serie con aproximación. Volver arriba en cada cambio de fase. (App, S)
- **Registro a mano lento:** al elegir un ejercicio, su serie aparece unos 3,200 px más abajo, tras la lista. No muestra lo de la vez pasada, y «Otra serie» borra las repeticiones. (App y código, M)
- **Corregir repeticiones** pide abrir, enfocar y escribir. Poner «Hiciste − 10 +» en el descanso. (Código, S)
- **Kilos movidos:** cuenta una sola mancuerna aunque el peso sea «cada una». (App, S)
- **Plancha:** empieza a contar al tocar, sin tiempo para colocarse. Dar 5 segundos. (Código, S)
- **Plancha lateral y estiramientos:** el cronómetro no avisa el cambio de lado. (Revisión, M)
- **Teléfono bloqueado:** al volver para marcar la serie, un 3-2-1 tapa la pantalla. (Revisión, S)
- **Encabezado:** va una serie atrás, «Serie 1 de 16» mientras haces la segunda. (App, S)
- **Constancia:** la racha es diaria. Con lunes, miércoles y viernes nunca pasa de 2. Medir semanas cumplidas. (Revisión, M)
- **Progreso:** «Esta semana» solo muestra calorías y proteína. Abrir con sesiones, minutos y series por músculo. (App, M)
- **Marcas:** pasar de 60 kg × 6 a 60 kg × 10 no se celebra si hubo un 62.5 kg antes. (Revisión, S)
- **Buscador:** «sentadillas», «desplantes», «flexiones» y «abdomen» dan cero resultados. (Revisión, S)
- **Libras:** la nota de progresión sale en kilos y el peso no cae en discos reales. (Código, M)
- **Sesgo a nado:** «Nuevo entreno» abre en Natación, la cabecera muestra «Alberca de 25 m» y «Travesías» solo cuenta nado, también para quien va al gimnasio. (App, S)
- **Textos:** «RIR 2» sin explicar y «3×35» en plancha sin decir segundos. (Código y app, S)
- **«Empezar» en Pesas** rota por calendario, sin mirar lo que hiciste. (Revisión, S)
- **Botones «Otra serie» y «Quitar»:** cerca de 30 px de alto, juntos y sin deshacer. (Revisión, S)

## 5. Reloj y carrera

| # | Qué pasa | Dónde | Arreglo | Esf. | Marca |
|---|---|---|---|---|---|
| 5.1 | Un entreno registrado a mano y el mismo del reloj quedan como dos sesiones, porque el manual no guarda hora. | `src/web/screens/NuevoEntreno.tsx:319`, `src/worker/workouts/merge.ts:70` | Preguntar «¿Es el mismo que marcó tu reloj?» y unirlos. | M | Código |
| 5.2 | La carrera guiada pierde la distancia del reloj al fusionarse. | `src/shared/workout-metrics.ts:4`, `src/worker/workouts/merge.ts:79` | Copiar distancia y tiempo en movimiento solo donde falten. | S | Código |
| 5.3 | El pulso y las calorías que llegan después de la fusión se descartan. | `src/worker/workouts/merge.ts:86` | Recordar a qué sesión se unió la del reloj. | M | Revisión |
| 5.4 | De 0 a 30 min corriendo: si Android congela la app con el teléfono bloqueado, los tramos vencidos no se recuperan y la sesión no cuenta. El congelamiento no se probó en un teléfono. | `src/web/screens/ReproductorRutina.tsx:635`, `RestTimerService.kt:173` | Recuperar los tramos por hora de inicio; después, avisos desde el servicio de Android. | L | Revisión |
| 5.5 | El cardio de máquina abierto desde su ficha se registra como pesas, con repeticiones y kilos. | `src/web/screens/FichaEjercicio.tsx:38` | Registrar minutos y contarlo en Cardio. | M | Revisión |

## Lo que está bien

- Un toque por serie, más uno opcional para el esfuerzo.
- Recargar la página conserva la serie; «Fácil» propone un escalón más de peso.
- Superseries y cambio de ejercicio conservan lo hecho.
- Los pesos iniciales son prudentes y el filtro por equipo se respetó en las rutinas probadas.
- La ficha del ejercicio muestra récord, 1RM estimado, gráfica y últimas sesiones.
- El guardado del reproductor de pesas es una sola transacción.

## Orden propuesto

1. **Confianza:** 1.1 a 1.6, 1.8, 2.1 y 2.8. No perder ni ensuciar datos y acertar en el primer día.
2. **Entrenador correcto:** 2.2 a 2.7.
3. **Tu rutina:** 3.1, 3.3, 3.4 y 3.5; después 3.2.
4. **Ganas de volver:** semanas cumplidas, progreso de entreno, kilos, − y + en repeticiones, preparación de plancha.
5. **Reloj, carrera y alberca:** sección 5 y 1.7.

## Sin comprobar

- Teléfono real: cierre de la app por Android, pantalla bloqueada, pantalla encendida, música de otras apps, Bluetooth y Health Connect.
- Calidad y variedad de las rutinas con la IA real: se probó sin ella.
- iPhone, lector de pantalla y contraste medido.

Pruebas automáticas: `tsc` sin errores. En la suite completa pasaron 3959 de 3960; falló por tiempo «el ritmo espera un toque…»,
y su archivo pasó completo en cuatro repeticiones aisladas.
