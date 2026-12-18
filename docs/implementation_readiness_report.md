# Etapa 9: preparación para implementar

**Estado de los defectos:** A1 a A7 corregidos el 2026-12-16, sin commit ni despliegue. Abajo se describe el código anterior.

**Documento:** `docs/superpowers/plans/2026-12-15-correccion-de-platillos.md` (líneas 59 a 525)
**Contexto:** el diseño enlazado en la línea 13.
**Ronda:** 1

## Estado de los revisores

| Revisor | Estado |
| --- | --- |
| `egm-implementation-readiness` (preparación) | completado |
| `egm-codebase-details` (exactitud frente al código) | completado; se interrumpió por el límite de uso y se reanudó |
| `egm-style` (redacción) | completado |

Sin duplicados:

* **Código:** 0 bloqueadores, 6 mayores y 1 menor.
* **Documento:** 0 bloqueadores, 10 mayores y 17 menores.

El plan ya está implementado. Por eso lo más útil de esta etapa son los defectos del código, que van primero.

## A. Defectos del código

"Reproducido" significa que una prueba temporal, ya borrada, confirmó el comportamiento de la función indicada. No se probó el recorrido completo en la aplicación. No se ejecutó el resto de las pruebas, `tsc` ni el build.

### A1. Una aclaración de cantidad aplica dos veces el factor aprendido - Mayor
* **Dónde:** `src/web/screens/NuevaComida.tsx:435`, `src/worker/meals/parse.ts` (`finalize`), `src/web/refine-merge.ts:20-22`.
* **Escenario:** el factor es 0.8 y en pantalla hay 48 g. La persona escribe "la mitad", la IA devuelve 24 y el servidor deja 19 g.
* **Causa:** la pantalla envía gramos ya ajustados y el servidor vuelve a multiplicar. Solo se evita si la IA repite exactamente los gramos enviados.
* **Comprobación:** la multiplicación se leyó en el servidor; se reprodujo que la pantalla acepta los 19 g.
* **Recomendación:** no aplicar el factor a un alimento que viene de un previo con el mismo alimento.

### A2. "Mojarra frita" rechaza el único alimento del catálogo que la cubre - Mayor
* **Dónde:** `src/worker/meals/parse.ts` (`foodTexts` y `resolveFood`).
* **Escenario:** "Tilapia cocida" tiene el alias "mojarra", pero los alias se ignoran cuando el nombre ya menciona proteína. Si la IA dice "Mojarra frita", se descarta por conflicto y queda `sin_coincidencia`. La persona tiene que elegir a mano.
* **Comprobación:** se reprodujo el conflicto y se confirmó el alias en `data/seed-foods.csv`.
* **Recomendación:** tomar en cuenta los alias que nombran un animal específico e ignorar solo los genéricos ("pescado", "carne").

### A3. Una nota que niega la proteína apaga la pregunta - Mayor
* **Dónde:** `src/shared/protein.ts:28` y `src/worker/meals/parse.ts` (`proteinQuestion`).
* **Escenario:** la nota dice "no es pollo", la IA responde "Pollo guisado" con 0.62 y no se pregunta.
* **Comprobación:** reproducido. El plan define la misma regla, así que el error está en ambos.
* **Recomendación:** tratar "no es X", "no X" y "ni X" como negación.

### A4. La comida puede guardarse sin foto - Mayor
* **Dónde:** `src/worker/meals/parse.ts:242-243`.
* **Escenario:** el primer análisis no da resultado y no guarda la foto. La persona agrega un alimento desde Frecuentes y luego aclara. Como ya hay alimentos previos, la foto no se sube.
* **Comprobación:** por lectura, sin reproducir.
* **Recomendación:** que la pantalla indique si ya tiene `photoKey` y que el servidor decida con ese dato.

### A5. Una cantidad en la aclaración reemplaza gramos ajustados de otro alimento - Mayor
* **Dónde:** `src/web/refine-merge.ts` (`mentionsAmount`, `mergeItem`).
* **Escenario:** un alimento está ajustado a 180 g. La persona escribe "y 2 tortillas", la IA devuelve 150 para ese alimento y se pierden los 180.
* **Comprobación:** reproducido. Es el hallazgo 2 de la etapa 5.
* **Recomendación:** decidir por alimento, no para toda la lista.

### A6. "Sin aceite" no quita el aceite si antes se tocó Menos o Más - Mayor, regla por decidir
* **Dónde:** `src/web/refine-merge.ts` y `src/web/components/ItemEditor.tsx:87-91`.
* **Escenario:** "Menos" marca todos los estimados como ajustados. Después, "sin aceite" ya no quita el aceite y sus kcal cuentan.
* **Comprobación:** reproducido. Conservar lo ajustado es intencional y hay una prueba que lo fija.
* **Recomendación:** distinguir el ajuste global del individual, o quitar el alimento cuando la aclaración lo niega por nombre.

### A7. Un alimento agregado a mano puede contar para las porciones aprendidas - Menor
* **Dónde:** `src/web/refine-merge.ts:26-31` y `src/worker/meals/calibration.ts:80`.
* **Escenario:** la persona agrega 100 g desde Buscar y aclara "fue el doble". Se guarda con `ai_grams: 200` y sin `ai_name`, como si fuera una fila anterior a la migración.
* **Comprobación:** se reprodujo la parte de la pantalla; la calibración se leyó.
* **Recomendación:** no copiar `ai_grams` a un alimento que no propuso la IA.

## B. Hallazgos mayores del documento

| # | Líneas | Qué dice el plan | Qué hace el código | Cuál conviene |
| --- | --- | --- | --- | --- |
| B1 | 243, 245 | Comparar siempre con `name_es` y `aliases` | Usa los alias solo si el nombre no menciona proteína | El código en parte: causa A2 |
| B2 | 117 | `carne` y `pescado` siempre son compatibles con sus animales | Quita el genérico si ya se nombra el animal | El código |
| B3 | 293, 309 | Una aclaración nunca guarda la foto | La guarda si `previous_items` está vacío | El código en parte: ver A4 |
| B4 | 477 | El enlace y las preguntas exigen que no haya `editId` | Solo lo exige el enlace | El código |
| B5 | 395 a 407, 425 | No menciona gramos repetidos por la IA | Conserva los de pantalla si la IA los repite | El código; falta ampliarlo (A1) |
| B6 | 460, 461, 474 a 482 | No cubre una respuesta tardía ni si Guardar se deshabilita | Ignora respuestas viejas y deshabilita Guardar durante la espera | El código |
| B7 | 400, 425 | Con el mismo nombre se conserva el alimento, aunque no tenga `food_id` | Solo se conserva si tenía `food_id`; el aviso sigue al alimento o a los gramos | El código |

**Recomendación para B1 a B7:** agregar una lista corta bajo la línea 3. `docs/especificacion.md` (líneas 319 a 328) ya recoge parte de estas reglas y se puede enlazar.

* **B8. Línea 407: `ref` repetido y fuera de rango comparten resultado.** "El segundo" solo tiene sentido si se repite, y la línea 425 manda emparejar por nombre antes. Separar los dos casos.
* **B9. Líneas 309 a 311: el paso no dice cuál es "la regla".** Además, el título promete explicar la foto y el texto no lo hace. Citar §1 del diseño y describir ambas cosas.
* **B10. Línea 525: no dice qué resultado se espera.** La IA nunca dijo atún en 5 repeticiones, así que volver a ver pollo no es un fallo. Escribir: si propone pollo con confianza menor que 0.7 y no hace su propia pregunta, debe aparecer la de Brazada; al aclarar `es atún`, la lista debe mostrar el atún.

## C. Hallazgos menores del documento

| # | Líneas | Problema |
| --- | --- | --- |
| C1 | 117 | Faltan `bistece` y `biste`, y la regla de "pechuga de pavo". El código los tiene. |
| C2 | 117 | Presenta `puerco`, `tocino` y `carnitas` como añadidos, pero ya están en §1 del diseño. |
| C3 | 478 | No dice que un alimento con `food_picked` deja de contar para la pregunta. El código lo excluye. |
| C4 | 415 | No dice que lo agregado a mano también marca `grams_touched`. El código lo hace. |
| C5 | 459, 476 | Falta el mensaje de una aclaración sin alimentos. |
| C6 | 377 a 380, 439 | `src/web/styles.css` aparece solo como condición y después del commit. El código sí lo cambió. |
| C7 | 199 a 201 | La lista de archivos omite `test/worker/helpers.ts` y `test/worker/semantic-foods.test.ts`. |
| C8 | 186 | Si se quita un alias, también hay que regenerar `0027_mx_recipes_2.sql`. |
| C9 | 283, 288 a 293 | Faltan pruebas para 0.7 exacto, `visible: false` y una nota de otro tema. |
| C10 | 406, 425 | No dice qué pasa si la IA cambia el nombre y no devuelve `ref`; con gramos ajustados quedan los dos alimentos. |
| C11 | 298, 472 | "FAIL en las pruebas nuevas" da a entender que fallan todas. |
| C12 | 425 | Define frases que la tabla no usa. |
| C13 | 342 a 347, 398, 399 | `F` e "Igual" no están definidos. |
| C14 | 211 a 233, 283 a 285 | Los ejemplos usan `r` sin asignarlo y no avisan que son esquemas. |
| C15 | 466, 503 | "Los dos avisos" y "la regla de 0.7" no nombran a qué se refieren. |
| C16 | 59 a 496 | Los títulos dicen "Task" y las referencias, "Tarea". |
| C17 | 73 a 518 | No hay constancia de que se hiciera la prueba manual de 375 px. |

## Comprobado por los revisores, sin diferencias

* Firmas y tipos de las tareas 1, 2, 5, 6 y 7.
* Migraciones `0027` y `0028`, condición SQL de la calibración y `KEEP_IF_NULL`.
* Textos de la interfaz y rutas de las pruebas citadas.
* `docs/especificacion.md` §5.1 y §10 están actualizadas.

**No comprobado:** el estado de producción.

## Orden sugerido

1. A1, A2 y A5: cambian kcal u obligan a elegir a mano en usos normales.
2. A3 y A4.
3. Decidir la regla de A6.
4. Anotar B1 a B7 bajo la línea 3 del plan.
