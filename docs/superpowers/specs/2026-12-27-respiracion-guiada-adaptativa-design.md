# Respiración guiada que se adapta

- **Fecha:** 2026-12-27
- **Estado:** Aprobado por Luis el 2026-12-27
- **Parte de:** [Rediseño del apartado Respiración](2026-12-25-apartado-respiracion-design.md)

Luis pidió llevar Respiración «a otro nivel» y planearlo a fondo. No ha dicho qué momento de uso le importa más ni qué siente que falta. El diseño parte del código actual y Luis lo aprobó completo.

## 1. Intención

Hoy Respiración marca bien un ritmo. La propuesta es que se sienta como una sesión acompañada: te recibe, te guía sin mirar la pantalla, cierra con calma y, con el tiempo, sugiere lo que mejor te funciona.

### Metas

1. Poder seguir una sesión completa con los ojos cerrados.
2. Que las sesiones de 3 minutos o más de los cinco ritmos principales tengan entrada, parte principal y cierre.
3. Que la sugerencia use el resultado de tus sesiones y explique por qué.
4. Que ningún camino te lleve sin aviso a retener el aire si marcaste embarazo o hipertensión.
5. Seguir respirando en un toque cuando hay prisa, sobre todo con SOS.

### Lo que no incluye

- Medir la respiración con cámara, micrófono o reloj.
- Puntos, medallas, rachas o avisos por no practicar.
- Promesas médicas.
- Nuevas condiciones en el perfil, como asma o problemas del corazón. Sería otro proyecto.
- Voz con IA en vivo, varias voces o música con licencia.
- Cambios a la respiración del descanso entre series.
- Alargar retenciones automáticamente.

### Sería un fracaso si

- Empezar cuesta más toques que hoy.
- SOS pregunta algo antes de arrancar.
- La voz suena sin que la persona la haya activado.
- La sugerencia presume una causa que no puede probar.

## 2. Cómo está hoy

| Hallazgo | Consecuencia |
|---|---|
| El ánimo inicial está dentro de «Ajustes y ánimo»; «Empezar ahora» y SOS no pasan por ahí. | Habrá pocos pares de antes y después. Sin eso, la sugerencia no puede aprender. |
| Sin `m` en el enlace, la sesión dura 1 minuto. | Una sesión con entrada y cierre no cabría en el uso normal. |
| Al abrir, el ritmo elegido es Caja, que tiene dos retenciones. | El valor inicial no es el más prudente. |
| La sugerencia nocturna es 4-7-8 y no mira el perfil. | Puede sugerir retener 7 s a quien marcó embarazo o hipertensión. |
| Buenas noches tiene su propio reloj 4-7-8. No guarda la sesión ni usa el motor común. | El cuidado, la voz y el aprendizaje no llegarían ahí. |
| El enlace «Respirar» de Buenas noches es `?p=478`, sin duración ni origen. | Abre 1 minuto y se guarda como `manual`. |
| El perfil solo conoce embarazo, lactancia, diabetes, hipertensión, enfermedad renal y tiroides. | No se puede detectar asma, corazón ni epilepsia. |
| Aviso de salud ya advierte sobre retenciones, pero en otra pantalla. | Falta el aviso donde se elige el ritmo. |
| La app ya reproduce clips de voz creados con KittenTTS. | Se puede reutilizar; faltan las palabras de respiración. |
| Los clips se guardan en el teléfono la primera vez que se usan. | La voz funciona sin conexión solo después de esa descarga. |

## 3. Qué dice la evidencia

Se consultaron resúmenes de búsqueda, no los artículos completos. Sirven para orientar el diseño, no para prometer resultados.

- [Balban y otros, 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC9873947): 5 minutos diarios de respiración, sobre todo suspiro cíclico, mejoraron el ánimo más que la meditación. Es un solo ensayo.
- [Bentley y otros, 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC10741869/): entre las prácticas eficaces eran comunes la guía humana, varias sesiones y no quedarse por debajo de 5 minutos. Son asociaciones. Nuestra voz es sintética y no equivale a una guía humana.
- [Comparación de 2025](https://pubmed.ncbi.nlm.nih.gov/39864026/) con 84 estudiantes: 6 respiraciones por minuto aumentó más la variabilidad cardiaca que la respiración cuadrada o 4-7-8. También produjo una leve sobrerrespiración.
- No encontramos una guía sobre retener el aire con embarazo o hipertensión. La regla de este diseño es **criterio propio y prudente**, no una recomendación clínica.

Decisiones que salen de aquí: 5 minutos es la meta natural, no 10; el valor inicial no lleva retenciones; el aviso de mareo se conserva.

## 4. Enfoques

| Enfoque | A favor | En contra |
|---|---|---|
| **A. Sesiones que se adaptan, por entregas (propuesto)** | Usa el motor, la voz y los datos actuales. Cada entrega sirve sola. | Hay que tocar el reloj de la sesión con cuidado. |
| B. Biblioteca de audios guiados | Se siente rica desde el primer día. | Pesa más, no se adapta y un cambio de ritmo la desfasa. |
| C. Biorretroalimentación con sensores | Muy llamativa. | Poco fiable, pide permisos delicados y depende del equipo. |

La sesión se arma como **una lista de tramos calculada antes de empezar**. Se descartó encadenar varias sesiones, porque pausa, anillo, ciclos y resumen se partirían. También se descartó cambiar poco a poco cada fase, porque la voz y los segundos serían más difíciles de seguir.

## 5. La experiencia

```text
Respiración                              [SOS · 90 s]

¿Cómo llegas?  😞 🙁 😐 🙂 😄            opcional

┌ Sugerido ahora ─────────────────────────────┐
│ Suave 4-6 · 3 min                           │
│ Por la noche sueles terminar mejor con      │
│ este ritmo (4 sesiones).                    │
│ [ Empezar ahora ]   [ Ajustar ]             │
└─────────────────────────────────────────────┘

Elige un ritmo        (cuadrícula actual)
¿Cuánto tiempo?       1 · 90 s · 3 · 5 · 10
Voz                   No · Al inicio · Toda la sesión
[ Empezar ]
```

Durante la sesión, donde hoy dice el ciclo:

```text
Entrada · Ciclo 2 de 5
Principal · Ciclo 7 de 20
Cierre · Ciclo 1 de 3
```

«Ajustar» sustituye a «Usar esta sugerencia». La hoja «Ajustes y ánimo» pasa a llamarse «Ajustes».

## 6. Entregas

El orden cambia respecto a la primera propuesta. El cuidado va primero por seguridad, y el ánimo también, para juntar datos antes de que la sugerencia aprenda.

| Entrega | Qué cambia | Depende de |
|---|---|---|
| 1. Base y cuidado | Ánimo a la vista, mejores valores iniciales, reglas de retención, Buenas noches unificada | — |
| 2. Sesiones con arco | Entrada, principal y cierre | 1 |
| 3. Voz | Palabras por fase y frases de entrada y cierre | 2 |
| 4. Sugerencia que aprende | Preferencia por momento del día y su motivo | 1 |
| 5. Progresión | Ofrecer pasar de 3 a 5 minutos | 1 |

Cada entrega se prueba, se publica y se puede revertir por separado.

### Entrega 1. Base y cuidado

**Ánimo**

- La fila «¿Cómo llegas?» va arriba, es opcional y vale para cualquier forma de empezar.
- Nunca se rellena con el ánimo del día: son momentos distintos.
- SOS arranca sin preguntar. Si ya se había elegido un ánimo, se guarda.
- Con ánimo 1 o 2 aparece enseguida la línea de apoyo.
- «Otra vez» y «Listo» lo limpian, como hoy.

**Valores iniciales**

- Sin enlace, se abre Coherente 5.5 con 5 minutos.
- Al elegir un ritmo sin haber tocado la duración: Coherente, 5 min; Suspiro, 90 s; Activación, 1 min; los demás, 3 min.
- Si la persona ya eligió una duración en esa visita, se respeta, salvo el tope del ritmo.
- Un `m` válido en el enlace tiene prioridad.
- La sugerencia conserva sus duraciones actuales. Las entregas 4 y 5 definen las únicas excepciones.
- Si Activación no está disponible, un enlace a ella abre Coherente 5.5, no Caja.
- Cambiar solo la duración, o aceptar el ritmo sin retención, conserva el origen de la sesión. Elegir otro ritmo lo vuelve `manual`.

**Retenciones**

Un ritmo «con retención» es el que tiene alguna fase `hold`. Aplica a Caja, 4-7-8, modo libre y ritmos guardados.

| Situación | Qué pasa |
|---|---|
| Sin embarazo ni hipertensión en el perfil | Nota junto al ritmo: «Lleva retención. Si tienes asma, problemas del corazón o respiratorios, o estás en embarazo, consulta antes». Se puede empezar. |
| Con embarazo o hipertensión | No se sugiere. La nota cambia a «Lleva retención. Por lo que marcaste en tu perfil, consulta antes de usarlo». Si se elige a mano, ofrece «Usar un ritmo sin retención» y pide marcar «Lo entiendo» para seguir. |
| No se pudo leer el perfil o sus condiciones están dañadas | La sugerencia evita retenciones. A mano, se comporta como la fila anterior, con la nota general de la primera fila. Datos dañados no equivalen a «sin condiciones». |
| El perfil sigue cargando | No se muestra la sugerencia ni se deja empezar un ritmo con retención. SOS sí funciona. |

- Equivalentes sin retención: 4-7-8 pasa a Suave 4-6 y Caja pasa a Coherente 5.5. En modo libre, el botón pone en cero las dos retenciones y, si el ciclo queda fuera de los límites, usa Suave 4-6.
- «Lo entiendo» vale para el ritmo elegido y se borra al cambiarlo.
- Un enlace a 4-7-8 o Caja con embarazo o hipertensión abre su equivalente, con este texto: «Elegimos un ritmo sin retener el aire por lo que marcaste en tu perfil». Si el perfil no se pudo leer, dice: «Elegimos un ritmo sin retener el aire». El equivalente de 4-7-8 conserva el tema nocturno.
- A quien marcó una condición, el texto no se la nombra, porque otra persona puede estar viendo el teléfono.
- Con embarazo marcado, Activación no aparece: su propio aviso ya dice que no se use.
- Lactancia no activa la regla.

**Noche**

- El tema ámbar se usa con 4-7-8, con su equivalente y en cualquier ritmo que empiece entre las 21:00 y las 4:59, incluido SOS.
- Se decide al empezar y no cambia a media sesión.

**Buenas noches**

- La tarjeta 4-7-8 deja de tener reloj propio. Muestra el ritmo y un botón «Empezar» hacia `/respiracion?p=478&t=night&m=3&go=1`.
- El enlace «Respirar» de arriba se quita, porque haría lo mismo.
- La lista de cierre y el ánimo nocturno siguen igual. Los ciclos guardados en el ritual anterior se ignoran.
- Sigue siendo un toque: la cuenta 3-2-1 arranca al terminar de leer el perfil. Con una condición marcada arranca el equivalente sin retención y el texto se ve durante la cuenta.
- `go=1` pasa a funcionar con `t=sos` y `t=night`. El audio se prepara en el toque de Buenas noches; si queda bloqueado, aparece el aviso actual.
- La lista y el ánimo nocturno se guardan antes de salir hacia la sesión, para que no se pierdan.

### Entrega 2. Sesiones con arco

**Cuándo hay arco:** sesiones de 3 minutos o más con los cinco ritmos de la tabla. SOS, Suspiro, Activación, modo libre y sesiones cortas siguen con un solo ritmo.

| Ritmo | Entrada | Principal | Cierre |
|---|---|---|---|
| 4-7-8 | 4-6, luego 3-5-6 | 4-7-8 | 4-6 |
| Caja de `n` segundos | inhala `n`, exhala `n` | la elegida | 4-6 |
| Coherente 5.5 | 4-5 | 5.5-5.5 | 4-6 |
| Suave 4-6 | 4-4 | 4-6 | 4-7 |
| Bajar tras entrenar | 3-4 | 3-6 | 4-6 |

En las filas de dos números, el primero es inhalar y el segundo, exhalar. En 3-5-6 el segundo es sostener.

**Reparto para una duración `T`**

1. Entrada: el menor entre 60 s y el 20 % de `T`, repartido por igual entre sus ritmos. Mínimo 2 ciclos de cada uno.
2. Cierre: el menor entre 45 s y el 12 % de `T`. Mínimo 2 ciclos.
3. Principal: el tiempo restante, redondeado al ciclo más cercano. Mínimo 1 ciclo.

Resultados calculados, en ciclos de entrada / principal / cierre:

| Ritmo | 3 min | 5 min | 10 min |
|---|---|---|---|
| 4-7-8 | 2+2 / 6 / 2 = 182 s | 3+2 / 11 / 4 = 307 s | 3+2 / 26 / 5 = 602 s |
| Caja 4 | 5 / 8 / 2 = 188 s | 8 / 12 / 4 = 296 s | 8 / 30 / 5 = 594 s |
| Coherente | 4 / 11 / 2 = 177 s | 7 / 18 / 4 = 301 s | 7 / 44 / 5 = 597 s |
| Suave | 5 / 12 / 2 = 182 s | 8 / 20 / 3 = 297 s | 8 / 49 / 4 = 598 s |
| Bajar | 5 / 14 / 2 = 181 s | 9 / 22 / 4 = 301 s | 9 / 54 / 5 = 599 s |

La parte principal ocupa entre el 62 % y el 82 % en estos casos. Los medios ciclos se redondean hacia arriba.

**Reglas del reloj**

- El ritmo solo cambia al terminar un ciclo. El círculo nunca salta.
- El tiempo sigue saliendo de marcas de reloj, sin sumar intervalos.
- La pausa congela el tramo, la fase y los segundos exactos.
- El anillo y el tiempo restante cubren toda la sesión. El ciclo se cuenta dentro de cada parte; los dos ritmos de entrada de 4-7-8 se cuentan juntos.
- **+2 min:** agrega ciclos a la parte principal. Durante el cierre, los agrega al cierre. Sigue el tope de 60 minutos.
- **Más lento / más rápido:** entra en el siguiente ciclo y aplica a todo lo que falta. Solo se ofrece si todos los ritmos restantes quedan dentro de los límites actuales. La parte principal se recalcula para terminar lo más cerca posible de la hora prevista; durante el cierre se recalcula el cierre.
- **Terminar:** acaba de inmediato, sin forzar el cierre.

**Qué se guarda:** el ritmo principal, con duración real, ciclos totales y ritmo promedio de los ciclos completos. No se guarda el detalle de los tramos. La Caja con otra duración conserva sus fases propias, como hoy.

El motor que usa el descanso entre series mantiene su comportamiento y sus ritmos.

### Entrega 3. Voz

**Opciones:** «No», «Al inicio» y «Toda la sesión». Empieza en «No» para que nada suene por sorpresa. Se recuerda en el teléfono y está a la vista antes de empezar.

- **Al inicio:** nombra las fases durante la entrada. Si no hay arco, durante los 3 primeros ciclos.
- **Toda la sesión:** nombra cada fase.
- Ambas dicen las frases de preparación, cierre y final cuando corresponden.

| Momento | Frase | Límite |
|---|---|---|
| Cuenta 3-2-1 | «Busca una postura cómoda.» | 2.5 s |
| Inhalar | «Inhala.» | 1.15 s |
| Segunda inhalación | «Y más.» | 0.8 s |
| Retener | «Sostén.» | 1.15 s |
| Exhalar | «Exhala.» | 1.15 s |
| Primer ciclo del cierre | «Vamos cerrando.», en lugar de «Inhala.» | 1.5 s |
| Final completo | «Listo. Respira normal.» | 3 s |

**Reglas**

- Es voz sintética pregenerada con KittenTTS y la misma voz de la app. No se presenta como grabación de una persona.
- Si falta un clip o llega tarde, se omite. Nunca lo dice la voz del sistema.
- Funciona con cualquier sonido de fondo, también con «Silencio». El audio se prepara dentro del toque que inicia la sesión.
- Al hablar, la voz sustituye la campana de esa fase y la campana inicial. Al final, la campana suena después de la frase.
- Pausar, terminar, salir o mandar la app al fondo corta la voz. Al continuar no se repite la fase; habla en la siguiente.
- «Silenciar» calla voz y fondo. Al activarlo vuelven los dos como estaban. Durante la sesión se puede cambiar el modo de voz.
- Usa el volumen normal, aunque el entrenamiento tenga elegido el perfil de alberca.
- Cuando la voz nombra una fase, el lector de pantalla no la repite. Sí anuncia pausa, reanudación y cambio de parte.
- Los clips se descargan al activar la voz o al abrir la pantalla con ella activada. Sin conexión y sin descarga previa, la sesión sigue con texto y vibración, y lo dice una nota.

**Antes de publicar:** escuchar cada clip en un teléfono, con y sin audífonos, y con cada fondo. Si la voz no resulta tranquila, la entrega se detiene; no bloquea las entregas 4 y 5.

**Licencia:** se mantiene el supuesto de uso no comercial de la [voz pregenerada](2026-12-20-voz-pregenerada-design.md). Si la app se vende o cobra, hay que resolver el registro con el proveedor antes.

### Entrega 4. Sugerencia que aprende

**Orden de decisión**

1. Estrés alto o ánimo bajo: SOS, como hoy.
2. Entreno reciente: Bajar tras entrenar, como hoy.
3. Regla por contexto: noche, poco sueño, energía baja o general.
4. Preferencia aprendida: puede cambiar el ritmo de la regla 3 y conserva su origen.
5. Filtro de cuidado: siempre al final, sobre cualquier resultado.

**Duración de la sugerencia:** Suspiro siempre dura 90 s. Los demás usan los 5 minutos aceptados para ese ritmo en la entrega 5, si existen; si no, los de la regla.

**Qué cuenta**

- Sesiones de respiración de los últimos 90 días, no borradas, con ánimo antes y después.
- Se excluyen SOS, modo libre, Activación y Bajar tras entrenar.
- Se excluyen las que empezaron en ánimo 5, porque ya no pueden subir.
- Hay dos momentos según la hora local en que se guardó: noche, de 21:00 a 4:59, y día. No se usa el origen guardado, porque muchas sesiones nocturnas dicen `manual`.

**Cuándo cambia la sugerencia**

- Al menos 2 ritmos tienen 3 sesiones válidas o más en ese momento del día.
- El mejor cambio promedio es positivo y supera por 0.5 puntos o más al ritmo de la regla. Si el de la regla tiene menos de 3 sesiones, debe superar por 0.5 al segundo mejor.
- Los candidatos son Suave, Suspiro, Coherente, Caja y, solo de noche, 4-7-8.
- Si hay empate, manda la regla.
- Antes de comparar se quitan los ritmos que el cuidado no permite sugerir.

**Texto:** «Por la noche sueles terminar mejor con Suave 4-6 (4 sesiones)». No se escribe «te ayuda» ni «te funciona», porque no se puede probar la causa.

**Control:** interruptor «Aprender de mis sesiones» en Ajustes, encendido al inicio y guardado en el teléfono. Al apagarlo vuelve la regla normal; no borra sesiones. Todo se calcula en el teléfono.

### Entrega 5. Progresión

- Solo ofrece pasar de 3 a 5 minutos. Nunca ofrece retener más ni llegar a 10.
- Aparece al terminar si hay 3 sesiones del mismo ritmo en 14 días, contando la actual, cada una de 160 s a 240 s, y en ninguna bajó el ánimo registrado.
- Texto: «¿Probamos 5 minutos la próxima vez?», con «Sí, 5 minutos» y «Así está bien».
- «Sí» cambia la duración inicial de ese ritmo en este teléfono. También se aplica a la sugerencia, según el orden de la entrega 4.
- «Así está bien» no vuelve a preguntar por ese ritmo en 30 días. Ignorar la pregunta cuenta igual.
- No aparece de noche, tras SOS, con ánimo final 1 o 2, ni en Suspiro, Activación o modo libre.

## 7. Datos, privacidad y versiones anteriores

- No hay migración, cambios de servidor ni ritmos nuevos en la base de datos.
- Se quedan en el teléfono: modo de voz, aprendizaje, duración preferida y última respuesta sobre progresión.
- Preferencias faltantes o dañadas vuelven a sus valores iniciales sin perder las demás.
- Otro teléfono puede calcular la misma preferencia cuando ya sincronizó las sesiones. No hereda los ajustes locales.
- En Privacidad hay dos cambios obligatorios: «Sugerido ahora» también usa condiciones (entrega 1) e historial con ánimo (entrega 4), y «sin grabaciones» deja de ser correcto con la voz (entrega 3).
- El Aviso de salud se ajusta en la entrega 1 para mencionar los ritmos sin retención.

## 8. Decisiones anteriores que cambian

| Rediseño del 25 de diciembre | Ahora |
|---|---|
| Sin guía de voz | Voz opcional con los clips que ya usa la app. La voz del sistema sigue descartada. |
| La noche depende solo del ritmo | También depende de la hora y del ritmo equivalente. |
| Ánimo inicial dentro de Ajustes | A la vista, opcional. |
| La sugerencia usa solo el día actual | También usa condiciones e historial local. |

Lo demás de ese diseño sigue vigente: SOS inmediato, límites de fases, accesibilidad, sesiones guardadas desde 30 s y lenguaje sin culpa.

## 9. Casos que no deben fallar

| Caso | Resultado esperado |
|---|---|
| Enlace a 4-7-8 mientras carga el perfil | No arranca ni muestra una sugerencia que luego cambie. |
| SOS mientras carga el perfil | Arranca de inmediato. |
| Cambia el perfil y se vuelve a abrir Respiración | Usa las condiciones nuevas. |
| La app pasa al fondo durante un cambio de tramo | Pausa y conserva la posición. |
| +2 min en el último ciclo del cierre | Extiende el cierre, sin volver a la parte principal. |
| Ritmo ajustado justo antes de cambiar de tramo | El ajuste entra en el siguiente ciclo del tramo nuevo. |
| Voz activada a mitad de una fase | Habla desde la siguiente. |
| Voz y fondo en silencio, audio bloqueado | La sesión sigue, sin aviso innecesario. |
| Voz activada y audio bloqueado | Aparece el aviso para activar el audio. |
| Sin ánimo inicial | Se guarda la sesión, pero no cuenta para aprender. |
| Historial ilegible | Se usa la regla normal. |
| Sesión a medianoche | Conserva la fecha local de guardado, como hoy, y cuenta como noche. |

## 10. Criterios de aceptación

**Entrega 1**

1. Empezar la sugerencia sigue siendo un toque; SOS nunca pide ánimo.
2. El ánimo elegido arriba se guarda desde la sugerencia, desde «Empezar» y desde SOS.
3. Con embarazo o hipertensión, ninguna sugerencia ni enlace abre un ritmo con retención sin una elección posterior de la persona.
4. Caja, 4-7-8, modo libre y ritmos guardados con retención muestran la nota que corresponde al perfil.
5. A quien marcó embarazo o hipertensión, ningún texto de esta pantalla se lo nombra.
6. Una sesión iniciada desde Buenas noches empieza con un toque, se guarda con origen `night` y no borra lo marcado en el ritual.

**Entrega 2**

7. La tabla de ciclos y segundos se cumple exactamente.
8. Los tramos cambian solo entre ciclos, también tras una pausa de 10 minutos.
9. +2 min y los cambios de ritmo funcionan en entrada, principal y cierre.
10. SOS y el descanso entre series no cambian.

**Entrega 3**

11. Con voz en «No» no se descarga ni suena ningún clip.
12. Con «Silencio» y voz activada, la voz suena desde el primer toque.
13. Pausar, silenciar, terminar o salir corta la voz.
14. Cada clip existe y cabe en su límite.
15. Con los clips ya descargados, una sesión completa se oye en modo avión.

**Entrega 4**

16. Con pocos datos, la sugerencia es idéntica a la de hoy, salvo por el cuidado.
17. SOS y entreno reciente siempre ganan a la preferencia.
18. Una preferencia con retención nunca salta el filtro de cuidado.
19. El motivo muestra el momento y el número de sesiones correctos.

**Entrega 5**

20. La pregunta aparece solo con las tres sesiones requeridas y respeta los 30 días.
21. Nunca cambia la duración sin un «Sí».

## 11. Pruebas

- **Reglas puras:** reparto de tramos, límites, cuidado, momentos del día, umbrales de aprendizaje y progresión.
- **Pantalla:** todos los caminos de entrada, SOS, carga lenta del perfil, pausa, fondo, silencio, voz y resumen.
- **Regresión:** descanso entre series, sincronización de sesiones, enlaces actuales y clips del entrenamiento.
- **A mano en Android:** audio al primer toque, audífonos, modo avión, vibración, botón Atrás y TalkBack.
- **A mano en pantalla de 320 px:** antes de empezar, controles de sesión y resumen.
- Antes de cerrar cada entrega: `npm test`, `npm run check`, `npm run lint`, `npm run fmt:check` y `npm run build`.

## 12. Riesgos y reversa

| Riesgo | Cómo se reduce |
|---|---|
| El reloj por tramos rompe pausa o ritmo | Pruebas con reloj controlado antes de conectar la pantalla. |
| La voz distrae o suena artificial | Apagada al inicio y revisión de oído obligatoria. |
| Se aprende de muy pocos datos | Mínimos por ritmo, diferencia mínima y texto prudente. |
| La pantalla inicial crece | Una fila nueva de ánimo y otra de voz; el resto sigue en Ajustes. |
| La regla de cuidado da falsa seguridad | Hay una nota para cada situación y no se afirma que un ritmo sea seguro. |

Como no cambian los datos guardados, cada entrega se revierte publicando la versión anterior. Las preferencias nuevas quedan ignoradas en el teléfono.

## 13. Cómo saber si valió la pena

Sin analítica nueva. A las 4 semanas de uso, Luis puede revisar en su historial:

- si más sesiones tienen ánimo antes y después;
- si las sesiones de 3 a 5 minutos se terminan;
- si dejó la voz encendida;
- si aceptó o cambió la sugerencia aprendida.

Las dos últimas dependen de su propia impresión, porque no se registran.

## 14. A criterio de quien construya

Nombres y división de archivos, detalles visuales dentro del estilo actual, volumen exacto de la voz y si el fondo baja un poco al hablar.
