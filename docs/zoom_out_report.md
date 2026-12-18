# Etapa 5: visión general inicial

**Documento:** `docs/superpowers/plans/2026-12-15-correccion-de-platillos.md` (líneas 1 a 500)
**División:** diseño, líneas 1 a 33; implementación, líneas 34 a 500.
**Contexto adicional:** ninguno.

## Estado de los revisores

| Revisor | Estado |
| --- | --- |
| `egm-zoom-out` (simplicidad y alcance) | completado |
| `egm-inventive-catalyst` (contradicciones de diseño) | completado |

Total, sin duplicados: 0 bloqueadores, 7 mayores, 8 menores.

La columna "Código actual" indica si el problema sigue en la rama `main`. Se comprobó leyendo el código; no se ejecutaron pruebas.

| # | Hallazgo | Severidad | Código actual |
| --- | --- | --- | --- |
| 1 | El plan parece pendiente, pero ya está implementado | Mayor | No aplica: es un problema del documento |
| 2 | Una cantidad en la aclaración afecta a toda la lista | Mayor | Abierto en parte |
| 3 | La pregunta de Brazada se reconoce por su texto exacto | Mayor | Abierto |
| 4 | La nota puede silenciar la pregunta cuando la contradice | Mayor | Abierto |
| 5 | Una comida aclarada con cambio de alimento no enseña porciones | Mayor | Abierto |
| 6 | Aclarar sin alimentos previos deja la comida sin foto | Mayor | Resuelto |
| 7 | No se contempla una respuesta que llega tarde | Mayor | Resuelto |

## Hallazgos mayores

### 1. El plan parece pendiente, pero ya está implementado
* **Revisor:** `egm-zoom-out`
* **Líneas:** 48 a 494; en especial 92, 218, 268 y 400.
* **Problema:** todas las casillas están sin marcar, pero el código, las migraciones `0027` y `0028` y los commits correspondientes ya están en `main`. El código se apartó del plan en varias reglas:
  * Línea 92: el código descarta `carne` y `pescado` genéricos cuando el nombre ya dice el animal. Con la regla del plan, "carne de pavo" sería compatible con res.
  * Línea 218: el código usa los alias solo si el nombre del alimento no menciona una proteína (`src/worker/meals/parse.ts`, `foodTexts`).
  * Líneas 268 y 400: ver los hallazgos 6 y 2.
* **Recomendación:** marcar el plan como ejecutado y anotar las diferencias. Quien lo siga al pie de la letra reintroduciría errores ya corregidos.

### 2. Una cantidad en la aclaración afecta a toda la lista
* **Revisores:** ambos
* **Líneas:** 363, 364, 373, 374, 380, 384 y 400.
* **Problema:** `mentionsAmount` da una sola respuesta para todo el texto. Si la persona ajustó el arroz a 180 g y escribe "y 2 tortillas", los gramos nuevos de la IA pueden reemplazar esos 180 g. Contradice el objetivo de la línea 5.
* **Código actual:** `src/web/refine-merge.ts` conserva los gramos si la IA los devuelve iguales. El riesgo queda cuando la IA los cambia. La prueba con "y 2 tortillas" no incluye un alimento con gramos ajustados.
* **Recomendación:** decidir por alimento. Reemplazar gramos ajustados solo si la aclaración nombra ese alimento o si hay un único alimento previo. Agregar la prueba del arroz.
* **Costo:** una cantidad ambigua se ignorará algunas veces y la persona tendrá que escribirla en el editor.

### 3. La pregunta de Brazada se reconoce por su texto exacto
* **Revisores:** ambos
* **Líneas:** 16, 250, 284 a 286, 431, 442 y 453.
* **Problema:** la frase está escrita por separado en `src/worker/meals/parse.ts` y en `src/web/screens/NuevaComida.tsx`. Si cambia una sola copia, dejan de funcionar el botón `Está bien` y el cierre automático, sin error visible. Con dos alimentos del mismo nombre no se sabe por cuál se preguntó.
* **Recomendación:** enviar un dato opcional con la posición del alimento por el que se pregunta. Como mínimo, construir la frase con una sola función en `src/shared`; esa opción no resuelve los nombres repetidos ni las versiones distintas de Worker y web.

### 4. La nota puede silenciar la pregunta cuando la contradice
* **Revisor:** `egm-inventive-catalyst`
* **Líneas:** 92, 254, 256 y 286.
* **Problema:** hay dos huecos.
  * Solo se reconoce `sin` como negación. La nota "no es pollo" comparte la palabra `pollo` con "Pollo guisado" y apaga la pregunta.
  * Si la nota dice "es atún" y la IA responde "Pollo guisado" con confianza 0.75, no se pregunta, porque supera 0.7.
* **Recomendación:** preguntar, sin importar la confianza, cuando la nota menciona una proteína que ningún alimento visible comparte. Tratar "no es X" y "no X" como negación.
* **Costo:** alguna pregunta de más si la nota habla de algo que no sale en la foto. La pregunta no bloquea Guardar.

### 5. Una comida aclarada con cambio de alimento no enseña porciones
* **Revisor:** `egm-inventive-catalyst`
* **Líneas:** 317 a 322, 336, 372 y 400.
* **Problema:** tras aclarar "es atún", `ai_food_id` sigue siendo el del pollo, pero `ai_grams` ya es la estimación para el atún. Si la persona corrige esos gramos, la muestra sirve para el atún y aun así se excluye (`src/worker/meals/calibration.ts:80`).
* **Recomendación:** elegir entre dos opciones: guardar aparte el alimento para el que se estimaron los gramos, o aceptar la pérdida y dejarla escrita. La segunda es razonable mientras la app sea de uso personal: se pierden muestras, pero no se aprende nada falso.
* **Costo de la primera opción:** una columna y una migración nueva.

### 6. Aclarar sin alimentos previos deja la comida sin foto
* **Revisor:** `egm-zoom-out`
* **Líneas:** 268, en conflicto con 437 y 439.
* **Problema:** el plan dice que una aclaración nunca guarda la foto, porque ya se guardó. Si el primer análisis no dio alimentos, no se guardó.
* **Código actual:** resuelto. Guarda la foto cuando `previous_items` está vacío.
* **Recomendación:** escribir la excepción en el plan.

### 7. No se contempla una respuesta que llega tarde
* **Revisores:** ambos
* **Líneas:** 27, 436, 437, 451 y 452.
* **Problema:** si la persona cambia de foto durante la petición, la respuesta anterior podría modificar la lista nueva.
* **Código actual:** resuelto con `parseRequest` en `src/web/screens/NuevaComida.tsx`.
* **Recomendación:** agregar la regla y su prueba a la Tarea 7. Decir también si Guardar queda activo durante la espera.

## Hallazgos menores

| # | Líneas | Problema | Recomendación | Revisor |
| --- | --- | --- | --- | --- |
| 8 | 5 a 7, 15, 478, 500 | El caso que originó el trabajo y el origen del 0.7 aparecen al final. No se aclara que la pregunta solo cubre proteínas. | Agregar dos o tres frases al inicio. | `egm-zoom-out` |
| 9 | 302 a 346 | No se explica para qué se guarda `ai_name`. | Decir quién lo usará. | `egm-zoom-out` |
| 10 | 15, 243, 478 | El umbral 0.7 sale de una sola foto y no se dice cómo revisarlo. La aclaración reemplaza la confianza original. | Guardar la confianza original o anotar que falta. | `egm-inventive-catalyst` |
| 11 | 44, 92, 220, 255 | "Sin proteína" y "proteína no reconocida" dan el mismo resultado. | Prueba que liste los nombres del catálogo sin proteína reconocida. | `egm-inventive-catalyst` |
| 12 | 193 a 198, 218 a 220 | Solo se filtran 5 candidatos; el correcto puede ser el sexto. | Pedir más candidatos antes de filtrar, sin aceptar parecidos más débiles. | `egm-inventive-catalyst` |
| 13 | 108 a 168 | Dos opciones nuevas en `buildMxSql` para una sola receta. | Usar una sola opción. | `egm-zoom-out` |
| 14 | 418 a 467 | La Tarea 7 reúne 13 comportamientos en un commit. | Separar la reorganización del comportamiento nuevo. | `egm-zoom-out` |
| 15 | 179, 202 | La Tarea 3 usa `mx_atun_mexicana`, creado en la Tarea 2, pero no declara esa dependencia. | Declararla. | `egm-inventive-catalyst` |

## Lo que resistió la revisión

* No se encontró otro reconocedor de proteínas ni otra función de fusión que se pudiera reutilizar.
* No se encontró optimización prematura.
* Las líneas 1 a 33 se mantienen en un nivel general, salvo los textos exactos de la línea 16.
