# Etapa 8: visión general intermedia

**Documento:** `docs/superpowers/plans/2026-12-15-correccion-de-platillos.md` (líneas 1 a 525, después de las correcciones de la etapa 7)
**Contexto:** el diseño enlazado y `zoom_out_report.md`.

## Estado de los revisores

| Revisor | Estado |
| --- | --- |
| `egm-zoom-out` (simplicidad y alcance) | completado |

0 bloqueadores, 4 mayores y 5 menores, nuevos o con estado cambiado. El revisor leyó el código relacionado, pero no ejecutó pruebas.

El objetivo, el problema y la arquitectura (líneas 5 a 9) ya se entienden sin contexto y coinciden con el código. Falta coherencia entre el encabezado y el resto.

## Hallazgos mayores

### 1. El aviso de estado no dice en qué se apartó el código
* **Líneas:** 3; afecta a 117, 243, 293, 425 y 477.
* **Problema:** "en algunas reglas; si difieren, vale el código" obliga a comparar todo. Diferencias encontradas:
  * **117:** `src/shared/protein.ts` descarta `carne` y `pescado` genéricos si el nombre ya dice el animal.
  * **243:** `foodTexts`, en `src/worker/meals/parse.ts`, usa los alias solo si el nombre del alimento no menciona proteína.
  * **293:** la aclaración sí guarda la foto si `previous_items` está vacío.
  * **425:** `src/web/refine-merge.ts` trata aparte los gramos que la IA repite sin cambios.
  * **477:** `!editId` solo limita el enlace. Al editar una comida, la pregunta sobre una foto nueva sí se muestra.
* **Recomendación:** agregar esas cinco diferencias, una línea cada una, bajo el estado.

### 2. El estado del diseño sigue contradictorio
* **Líneas:** 13, contra la línea 3 del diseño.
* **Problema:** el plan dice "aprobado"; el diseño, "propuesta para aprobación". Quedó pendiente en la etapa 7 a la espera del autor.
* **Recomendación:** que el autor lo confirme. Si no se puede confirmar, quitar el paréntesis del plan.

### 3. El ajuste del 0.7 promete una medición para la que faltan datos
* **Líneas:** 51.
* **Problema:** al aclarar, la confianza original suele reemplazarse por la de la respuesta nueva. Se pierde en las comidas corregidas, que son las que sirven para mover el umbral. Tampoco se guarda si salió la pregunta.
* **Recomendación:** decir que la confianza del primer análisis se anota a mano antes de aclarar. No conviene agregar una columna para 20 comidas.

### 4. La regla de gramos contradice el objetivo y no figura como límite
* **Líneas:** 21, contra 7; detalle en 399 y 409.
* **Problema:** con el arroz ajustado a 180 g, "y 2 tortillas" permite que la IA cambie esos 180 g.
* **Recomendación:** agregar a "Límites conocidos" que una cantidad en la aclaración puede reemplazar los gramos ajustados de otro alimento. Corregir el código es una decisión aparte.

## Hallazgos menores

| # | Líneas | Problema | Recomendación |
| --- | --- | --- | --- |
| 5 | 26, contra 3 | "Trabajar en la rama..." sigue en presente en un plan ya ejecutado. | Borrarla o pasarla a pasado. |
| 6 | 15, contra 525 | Se excluye corregir comidas guardadas y luego se pide corregir una a mano. | Escribir "una función para corregir comidas ya guardadas". |
| 7 | 53 | `Calculado con` solo aparece si el nombre del catálogo difiere del que dio la IA. | Decir que el error también se nota por el nombre del platillo. |
| 8 | 19 | Parece que basta con una confianza menor que 0.7; hay más condiciones. | Enlazar §1 del diseño. |
| 9 | 45, 54 y 55 | "Huevo con chorizo" aparece dos veces y las consultas a D1 son detalle de implementación. | Dejar un solo caso y mover el dato de D1 a la Tarea 3. |

Los hallazgos 5 a 9 y el 4 tocan texto que se agregó o conservó en las correcciones de la etapa 7.

## Estado de los hallazgos de la etapa 5

| # | Estado en el documento |
| --- | --- |
| 1 | Resuelto en parte (ver hallazgo 1) |
| 2 | Abierto, mayor (ver hallazgo 4) |
| 3 | Abierto, mayor. La línea 20 advierte la dependencia, pero la frase sigue duplicada en el código. |
| 4 | Abierto, mayor. "No es pollo" apaga la pregunta y no está en "Límites conocidos". |
| 5 | Abierto, mayor. No se dice que se pierden muestras válidas hechas tras aclarar. |
| 6 | Abierto, mayor, solo en el documento: falta la excepción en la línea 293. |
| 7 | Abierto, mayor, solo en el documento: las líneas 455 a 481 no mencionan la respuesta tardía. |
| 8 | Resuelto |
| 9 | Abierto, menor |
| 10 | Abierto en parte (ver hallazgo 3) |
| 11 | Resuelto como límite declarado; no se agregó la prueba sugerida |
| 12 | Abierto, menor |
| 13 | Abierto, menor. Ya implementado; no conviene rehacerlo. |
| 14 | Abierto, menor. Sin efecto práctico. |
| 15 | Abierto, menor |

## Comprobado y correcto

* **Línea 3:** los commits citados están en `main`.
* **Línea 9:** el descarte por proteína sirve a todas las entradas.
* **Línea 21:** coincide con la regla de gramos del diseño.
* **Líneas 31 a 37:** los siete textos coinciden con el código.

**No comprobado:** si `0027` y `0028` están aplicadas en producción, ni si la comida del 2026-12-15 sigue registrada como pollo.

## Cambio mínimo sugerido por el revisor

Corregir la línea 13, listar las diferencias bajo la línea 3, borrar la 26 y agregar a "Límites conocidos" los hallazgos 2, 4 y 5 de la etapa 5. Recortar las líneas 15, 45 y 55 para que el encabezado no crezca.
