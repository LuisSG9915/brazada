# Bloque 1B: tu semana, con o sin comidas, y lo planeado contra lo hecho

Fecha: 2026-12-28. Estado: aprobado por Luis, con sus tres ajustes. Sin implementar.

## Por qué

HUAWEI Health+ (Plan Fit) cierra la semana diciendo qué tocaba, qué se hizo y qué cambia. En Tali, `/revision` gira alrededor de la comida: quien solo
entrena recibe un «0 de 7», un consejo de registrar comidas y, muchas veces, ni siquiera el aviso. Tampoco dice si se cumplió lo planeado.

## Cómo está hoy

- La tarjeta de Hoy solo sale si hubo calorías en 7 días (`Hoy.tsx`, `day.avg7.kcal > 0`).
- El aviso Web Push se omite y el resumen del coach no se genera con 0 comidas (`loggedDays === 0` en `push/weekly-review.ts`).
- Sin comidas, el consejo y la acción sugerida siempre son registrar comida (`shared/weekly-review.ts`).
- El lunes, la tarjeta invita a revisar la semana que terminó, pero la pantalla suma de martes a lunes: pierde un día y mete otro.
- La semana planeada vive en el perfil de entrenamiento, sin historial: si se cambia, no se sabe qué tocaba antes.
- En producción hay 2 perfiles de entrenamiento y ningún plan o programa activo: lo que importa es la semana del perfil.

## Enfoques

- **Reglas fijas y una sola propuesta (elegido):** se puede explicar en una frase, funciona sin IA ni costo y se prueba completo.
- Que la IA proponga el cambio: más flexible, pero cuesta por semana y sus cambios no se pueden garantizar seguros.
- Solo mostrar planeado contra hecho: más simple, pero deja el ajuste en manos de la persona, que es lo que falta hoy.

## 1. Sin comidas también hay semana

- **0 comidas:** desaparecen «Registraste comida 0 de 7», «Días registrados», calorías y proteína. Quedan entrenos, planeado contra hecho, sueño,
  natación y peso. El consejo y la acción sugerida hablan de entreno o sueño, nunca de registrar comida.
- **1 a 4 días con comida:** como hoy.
- **Semana sin nada** (ni comidas, ni entrenos, ni sueño): «Todavía no hay nada de esta semana. Tus metas y tu reflexión siguen aquí.»
- **Tarjeta de Hoy:** sale si en la semana revisada hubo comidas, entrenos o sueño.
- **Web Push:** se envía si hubo comidas o entrenos. Sin comidas, el texto empieza por los entrenos.
- **Resumen del coach (IA):** se genera si hubo comidas o entrenos. Sin comidas, sus datos van como `null`, que la instrucción ya manda no mencionar.
  Son más llamadas que hoy, dentro del mismo tope diario y cupo por persona.
- **Lunes:** la pantalla revisa de lunes a domingo de la semana que terminó. Los demás días sigue como hoy: los últimos 7 días.
- **Fechas a la vista:** «Los números» lleva el subtítulo «Últimos 7 días · 23 dic – 29 dic»; domingo y lunes, «Semana · 21 dic – 27 dic».

## 2. Planeado y hecho

Una tarjeta nueva, arriba de «Los números». Siempre usa la semana de calendario, con su subtítulo: «Lunes a domingo · 28 dic – 3 ene». Si la semana
sigue en curso, termina en «· en curso». El lunes muestra la que terminó.

```
Planeado y hecho                         3 de 4
Lun  Gimnasio            ✓ Hecho
Mié  Natación            ✓ La hiciste el jueves
Vie  Gimnasio            No se hizo
Sáb  Carrera             Hoy / Falta
También: caminata el domingo
```

- **Cuenta como hecha:** la misma actividad ese día; o en otro día de la semana sin esa actividad planeada. Un entreno cumple una sola sesión, y dos
  iguales el mismo día cuentan como uno: suele ser el mismo, anotado por el reloj y a mano.
- **Otra actividad el mismo día** se muestra («Hiciste bici») y también cuenta: se entrenó.
- Lo que sobra va en «También». Las caminatas que detecta el reloj no cuentan si caminar no es parte de su semana, igual que en la racha.
- Hoy y los días que faltan nunca salen como «No se hizo». Los descansos no se listan.
- «No se hizo» va en color neutro, sin rojo ni reproche.
- Sin semana configurada, la tarjeta invita: «Elige tus días y aquí verás cómo te fue», con enlace a Perfil.
- Con un plan o programa activo usa `trainingForDate`, la misma regla que Hoy.
- **Qué tocaba:** al abrir Hoy o la revisión, el teléfono guarda las actividades de esta semana y la siguiente (`training_week_plans`, en `meta`). Los
  días pasados quedan fijos; hoy y los siguientes se actualizan si cambia la semana. Guardar también la siguiente cubre los días en que no se abre la app.
- **Sin copia completa** de los 7 días, los que faltan usan la semana actual y la tarjeta lo dice: «Según tu semana de ahora».

## 3. Un ajuste, con un toque

Debajo, como máximo **una** propuesta. Solo el domingo y el lunes, con la semana del perfil y sin plan o programa activo.

**Hacen falta dos semanas reales:** la revisada y la anterior, ambas con la copia completa de los 7 días. Mientras no existan, solo se ve «Planeado y
hecho», sin propuesta ni «Sin cambios». Vale para las tres reglas: «Subir» también necesita saber que las dos semanas se cumplieron. Si se publica
antes del lunes 4 de enero de 2027, la primera propuesta posible es la del domingo 17.

Gana la primera que aplique:

| Orden | Si pasó | Propone |
| --- | --- | --- |
| 1. Mover | Dos semanas seguidas no se hizo un día, pero sí la misma actividad en el mismo día de descanso | «Pasar natación del miércoles al jueves» |
| 2. Bajar | En cada una de las dos últimas semanas faltaron 2 o más sesiones | «Pasar de 5 a 4 días: descansar el viernes», el día que más faltó |
| 3. Subir | Dos semanas completas, esfuerzo registrado suficiente y promedio de 6 o menos, sin dolor y sin límites de recuperación | «15 minutos más el sábado», en la sesión más corta y hasta 90 min |
| 4. Nada | Lo demás | «Tu semana te está funcionando. Sin cambios.» |

- **Esfuerzo suficiente:** en cada una de las dos semanas, al menos 2 sesiones cumplidas tienen esfuerzo registrado, y son por lo menos la mitad. Un
  entreno sin esfuerzo (como los del reloj) nunca cuenta como fácil: se excluye del promedio. Si no alcanza, queda en «Sin cambios».
- «Bajar» nunca deja menos de 2 días. En modo suave no se propone «Subir».
- Son 15 minutos y no 10 porque el perfil solo acepta duraciones de 15 en 15.
- Una vez aplicado un ajuste, no se propone otro hasta la semana siguiente. «Deshacer» lo permite de nuevo.
- Una sesión pendiente no cuenta como faltante ni usa un entreno que le sirve a un día que ya pasó. Si el domingo es el día que se cambiaría, la propuesta sale el lunes.
- **Un toque aplica:** botón «Aplicar a mi semana». Después muestra «Listo, desde esta semana» o «desde mañana» y **«Deshacer»**, mientras la pantalla siga
  abierta. «Ahora no» la oculta esa semana.
- Antes de guardar se lee el perfil del servidor. Si esos días cambiaron en otro teléfono, no pisa nada: lo dice y vuelve a calcular.
- Necesita conexión. Sin ella el botón queda desactivado y lo explica.
- Al aplicar o deshacer se reprograman los recordatorios con `refreshLocalReminders()`, que solo lee la configuración. No se llama a
  `saveLocalReminders`: así se conservan todas las claves de `LocalReminderConfig`, incluida `revision` (el aviso del domingo).
- La sugerencia diaria y las metas de comida ya se calculan con esa semana, así que cambian solas.
- No toca plan, programa, metas de peso ni calorías fijadas a mano. La exigencia de cada sesión ya la ajusta la sugerencia diaria; aquí solo cambian
  días y minutos.

## Dónde va

- `src/shared/week-plan.ts` (nuevo, puro): `planVsDone(...)` y `weekAdjustment(...)`.
- `src/shared/weekly-review.ts`: textos sin comidas. `src/worker/push/weekly-review.ts`: condiciones del aviso y del coach.
- `src/web/db/week-plan.ts` (nuevo): copia de la semana, lectura local y aplicar o deshacer.
- `src/web/components/PlanVsDone.tsx` (nuevo) y `Revision.tsx`. `Hoy.tsx`: condición de la tarjeta.
- Sin migraciones, sin cambios al APK y sin tratamientos de datos nuevos.

## No incluye

Mover sesiones de un plan o programa, reponer sesiones perdidas, cambiar ejercicios, historial de ajustes ni comparar varias semanas.

## Cómo se comprueba

- 0 comidas con entrenos: ninguna mención a comida en pantalla, aviso ni datos para la IA. Semana vacía: sin aviso ni llamada a la IA.
- Lunes: los números y las fechas son de lunes a domingo.
- Sesión hecha, movida, cambiada por otra, faltante y pendiente; un entreno no cumple dos; caminatas del reloj fuera.
- Cambiar la semana el domingo no altera lo que se muestra como planeado de lunes a sábado.
- Cada propuesta con su caso y su límite; ninguna con plan o programa; «Subir» nunca en modo suave ni con dolor.
- Sin dos semanas con copia completa no hay propuesta. Esfuerzo ausente o insuficiente: «Sin cambios», nunca «Subir».
- Aplicar, deshacer, perfil cambiado en otro teléfono y sin conexión. La configuración de recordatorios queda idéntica.
