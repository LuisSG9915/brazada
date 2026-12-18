**What this proposes**

El plan busca que, cuando la IA confunde un platillo en una foto (por ejemplo, atún por pollo), el error se vea y se corrija antes de guardar. Una función compartida detecta proteínas en los nombres. El Worker la usa para rechazar alimentos del catálogo con otra proteína y para preguntar `¿Es correcto «…»?` cuando la confianza es menor que 0.7; la pregunta nunca impide guardar. La persona puede escribir una aclaración como `es atún`, y la respuesta de la IA se fusiona con la lista actual sin reemplazar los alimentos elegidos a mano ni, salvo que se mencione una cantidad, los gramos corregidos. Cada alimento guardado recuerda la primera propuesta de la IA, para que cambiar de alimento no altere las porciones aprendidas. También se agrega "Atún a la mexicana" al catálogo y se actualiza la especificación; migrar producción y desplegar queda fuera, con visto bueno aparte.

**How the existing system works, per this document**

El documento no lo describe de corrido; esto lo reconstruí de pistas en las tareas. La persona envía texto o foto desde "Nueva comida", un Worker consulta a una IA y recibe alimentos con nombre, gramos, confianza y a veces una pregunta. El Worker asocia cada uno con un alimento del catálogo, por `match_id` o por parecido, o lo marca `sin_coincidencia`. La pantalla permite editar la lista y guardarla, y hay una cola sin conexión que conserva resultados. Aparte, el sistema aprende de los gramos corregidos un factor que ajusta porciones futuras. No pude saber en qué orden se busca un alimento, qué son las `hidden_additions` ni cómo se aplica ese factor.

# Etapa 6: prueba de comprensión

**Documento:** `docs/superpowers/plans/2026-12-15-correccion-de-platillos.md` (líneas 1 a 33 y 34 a 500)
**Revisor:** `egm-comprehension`, completado. Leyó solo el plan, sin el diseño ni el código.

Sin bloqueadores: pudo explicar todas las secciones. Hay 10 hallazgos mayores y 6 menores.

## Parte general (líneas 1 a 33)

**1. [Mayor] Falta el punto de partida. Líneas 5 a 11, 500.**
No se explica el flujo actual ni el caso que motivó el cambio. Que una foto de atún quedó registrada como pollo solo se deduce en la línea 500. Bastaría un párrafo inicial con el incidente y el recorrido foto, IA, catálogo, edición, guardado.

**2. [Mayor] La regla para preguntar no está completa en ningún lugar. Líneas 7, 15, 252 a 266, 286.**
Hay que armarla con casos de prueba: foto, sin `refine`, sin pregunta de la IA, alimento con `visible: true`, proteína en el nombre, confianza menor que 0.7, nota que no la menciona, y se elige el de menor confianza. Tampoco se dice qué mide `confidence` (¿identidad o gramos?). Conviene escribir la regla en una lista.

## Parte detallada (líneas 34 a 500)

**3. [Mayor] Los sinónimos de proteína no están en el plan. Línea 94.**
Se remite a "§1 del diseño". El enlace existe (línea 11), pero la Tarea 1 no se puede implementar solo con este documento: las pruebas dependen de palabras como `bistec`, `chorizo` y `camarones`. Además, la regla de `proteinConflict` nunca se enuncia. Se deduce que hay conflicto solo si ambos nombres mencionan proteínas y ninguna es compatible.

**4. [Mayor] No se explica cómo se resuelve un alimento. Líneas 180 a 220.**
`match_id`, "parecido", "los 5 candidatos" y `sin_coincidencia` aparecen sin definición. No se dice el orden entre `match_id`, búsqueda por nombre y búsqueda por parecido, ni si hay un mínimo de parecido. Tampoco queda claro si el filtro de proteína se aplica a la búsqueda por nombre. La prueba de la línea 203 depende de ese orden.

**5. [Mayor] `ref`, `hidden_additions` y `visible` se usan sin definirse. Líneas 244, 245, 267, 277 a 286, 362 a 364.**
El sentido de `ref` (la posición del alimento en la lista enviada) se aclara hasta la Tarea 6. No se explica el límite de 0 a 29 ni qué pasa con más de 30 alimentos. Tampoco se dice qué son las `hidden_additions` ni si entran en `next` al fusionar.

**6. [Mayor] La calibración se da por conocida. Líneas 312 a 334, 345.**
No se explica qué son las porciones aprendidas, `MIN_SAMPLES`, `WINDOW` ni el factor, ni por qué cambiar de alimento las altera. En la tabla, `F` no está definido; parece ser "el mismo alimento". Tampoco se dice qué `ai_name` lleva un alimento agregado a mano: si es `null`, coincide con el caso "fila anterior", que sí cuenta.

**7. [Mayor] La regla de los gramos tiene huecos y puede ir contra el objetivo. Líneas 5, 17, 363, 373 a 384, 389.**
- `mentionsAmount` evalúa toda la aclaración. Con `y 2 tortillas`, que cuenta como cantidad, los 180 g corregidos del atún parecerían quedar expuestos a ser reemplazados. No hay un caso que lo aclare.
- No se dice qué pasa con un aceite con `grams_touched` si la persona escribe `sin aceite`. La tabla solo cubre el aceite sin tocar y la aclaración `es atún`.
- Deshacer Menos o Más quita `grams_touched`. Si antes se escribieron gramos a mano, no se dice si la marca se conserva.
- No se dice si un alimento con `food_picked` recibe los gramos nuevos.

**8. [Mayor] El caso de `ref` inválido no coincide con la implementación. Líneas 382 y 400.**
La tabla dice que "el segundo cuenta como nuevo", pero la línea 400 manda emparejar después por nombre, así que ese segundo podría emparejarse. Para un `ref` fuera de rango no existe un "segundo". Conviene separar los dos casos y decir cuándo se intenta por nombre.

**9. [Mayor] "La pregunta de Brazada" no se define. Líneas 431, 442, 453.**
Parece ser la que genera el Worker por la regla de proteína, en contraste con la de la IA (`¿Maíz o harina?`). De esa diferencia dependen el botón (`Está bien` u `Omitir`) y cuándo se cierra. Tampoco se dice qué pasa con la pregunta después de una aclaración exitosa.

**10. [Mayor] No queda claro qué se envía al aclarar. Líneas 268, 284, 432, 434, 437.**
La línea 432 muestra solo `refine`, la 434 habla de un campo `text` que también contiene la aclaración, y la 268 contempla `image`. No se dice cómo se combinan nota, `text` y `correction`, ni si la foto se reenvía a la IA aunque no se almacene otra vez. `PHOTOS` y `photo_key` tampoco se definen. Un ejemplo de la petición completa lo resolvería.

**11. [Menor] Campos internos sin explicación. Línea 400.**
`per100`, `base_grams`, `ai_grams`, `cal_factor`, `grams_source` y `base_source` se listan sin decir qué guardan. La lista permite copiarlos, pero no comprobar que esté completa.

**12. [Menor] Nombres del catálogo y sus pruebas sin contexto. Líneas 18, 116, 138, 154, 161, 206.**
Faltan una frase sobre qué contiene `0023`, qué corrige `ALIAS_FIXES`, qué comprueban `CASOS` y `GENERICOS`, y a qué alimento corresponde `usda_2708505`.

**13. [Menor] "La persona" nombra dos papeles. Líneas 5, 17, 22, 496.**
A veces es quien usa la aplicación y a veces quien autoriza el despliegue. Usar "usuario" y "responsable" evita la duda.

**14. [Menor] Pruebas incompletas como ejemplo. Líneas 200 a 208, 258, 259.**
Usan `r` sin mostrar la llamada que lo produce; solo hay un comentario. El lector debe adivinar cómo armar la respuesta falsa de la IA.

**15. [Menor] Preparación local no descrita. Línea 487.**
"Con `npm run dev` y datos de prueba" no dice de dónde salen los datos, cómo aplicar `0027` y `0028` en local ni qué requiere la IA.

**16. [Menor] El origen de 0.7 aparece al final. Líneas 15 y 478.**
Que es un supuesto basado en una sola foto se dice hasta la Tarea 8. Debería estar junto a la constante.

## Conclusión del revisor

El objetivo y el orden de las tareas se entienden, pero el plan no es autosuficiente: quien no conozca el proyecto necesitaría el diseño y el código. Lo más urgente son los hallazgos 7 y 8, porque dejan abierto el comportamiento, no solo el vocabulario. Después, el 1, el 2 y el 10.
