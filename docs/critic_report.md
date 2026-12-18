# Etapa 7: revisión crítica

**Documento:** `docs/superpowers/plans/2026-12-15-correccion-de-platillos.md` (líneas 1 a 33)
**Ronda:** 1

## Estado de los revisores

| Revisor | Estado | Leyó el diseño enlazado |
| --- | --- | --- |
| `egm-design` (diseño) | completado | Sí |
| `egm-structural` (estructura) | completado | No |
| `egm-style` (redacción) | completado | No |

Total, sin duplicados: 0 bloqueadores, 8 mayores, 8 menores.

**Severidad cambiada:** `egm-structural` marcó como bloqueador la falta de alternativas evaluadas. El diseño enlazado en la línea 11 sí las tiene (líneas 145 a 151), así que aquí queda como mayor: falta la referencia, no el análisis.

"El diseño" es `docs/superpowers/specs/2026-12-15-correccion-de-platillos-design.md`.

## Hallazgos mayores

### 1. El plan se presenta como pendiente, pero el trabajo ya existe
* **Id:** `egm-design-1-5`. Coincide con el hallazgo 1 de la etapa 5.
* **Líneas:** 3, 18 y 21.
* **Problema:** la línea 3 pide ejecutarlo tarea por tarea, pero el código, las migraciones `0027` y `0028` y los commits ya están en `main`. Una sesión nueva podría rehacer el trabajo.
* **Recomendación:** agregar una línea de estado con la fecha, los commits y lo que falta en producción. Marcar las casillas.

### 2. El estado del diseño se contradice
* **Id:** `egm-design-1-2`
* **Líneas:** 11.
* **Problema:** el plan dice que el diseño está "aprobado el 2026-12-15". El diseño dice "propuesta para aprobación" en su línea 3. Comprobado en ambos archivos.
* **Recomendación:** el autor debe confirmar si hubo aprobación. Después se corrige el documento equivocado.

### 3. El objetivo promete más de lo que hace la regla
* **Id:** `egm-design-1-3`, `egm-style-1-1`, `egm-style-1-2`, `egm-structural-1-3`
* **Líneas:** 5, 7 y 15.
* **Problema:** el objetivo dice que un platillo mal identificado "se note". La pregunta solo sale si el nombre menciona una proteína reconocida y la confianza es menor que 0.7. En los demás casos, la persona tiene que notarlo con `Calculado con` o `¿Algo no es correcto?`. La línea 15 tampoco dice qué valor se compara con 0.7 ni que ese número es un supuesto basado en una sola foto.
* **Recomendación:** escribir el objetivo así: "que Brazada pregunte cuando la IA duda de la proteína y que siempre se pueda aclarar después de una foto, sin perder lo que la persona ya cambió". En la línea 15, decir que se pregunta si `confidence` es menor que 0.7, marcarlo como supuesto y enlazar "Cómo se mide" del diseño.

### 4. El encabezado no anuncia cambios que van más allá de las fotos
* **Id:** `egm-design-1-4`, `egm-structural-1-6`
* **Líneas:** 5, 7 y 24 a 30.
* **Problema:** el descarte por proteína también aplica a texto, voz y adiciones ocultas, y al `match_id` que elige la IA. Además cambia qué filas cuentan para aprender porciones y se agrega un platillo al catálogo. Puede haber más resultados `sin_coincidencia` al registrar por texto o voz.
* **Recomendación:** nombrar los tres cambios en `Architecture`. Agregar a `Review Focus` un caso de texto o voz con conflicto de proteína y uno de calibración con un alimento cambiado.

### 5. Faltan el problema, las no-metas, las alternativas y los riesgos
* **Id:** `egm-structural-1-1` a `egm-structural-1-4`, `egm-design-1-1`
* **Líneas:** 5 a 30.
* **Problema:** el plan no dice que las respuestas están en el diseño. Los límites de alcance de las líneas 20 y 22 están mezclados con reglas de git y textos de la interfaz.
* **Recomendación:** agregar una frase con el caso del atún, las no-metas principales y la alternativa descartada más cercana (cambiar solo la instrucción de la IA). Enlazar cada sección del diseño en lugar de copiarla.

### 6. No queda claro qué cambios de la persona se conservan
* **Id:** `egm-style-1-3`, `egm-design-1-7`
* **Líneas:** 5 y 17.
* **Problema:** la línea 5 protege todo lo que la persona cambió; la 17, solo el alimento que eligió o agregó. No se menciona qué pasa con los gramos. Tampoco se dice si hay un aviso cuando la persona eligió un alimento y luego escribe una aclaración que lo contradice.
* **Recomendación:** escribir "una aclaración nunca cambia un alimento que la persona eligió o agregó; los gramos siguen la regla del diseño §2". Decidir si hace falta el aviso.

### 7. "La persona" nombra dos papeles
* **Id:** `egm-style-1-4`. Coincide con el hallazgo 13 de la etapa 6.
* **Líneas:** 5, 17 y 22.
* **Problema:** en las líneas 5 y 17 es quien usa la aplicación. En la 22 es quien autoriza migraciones y despliegues en producción.
* **Recomendación:** usar "responsable del repositorio" en la línea 22.

### 8. Los textos exactos no dicen dónde van ni que hay lógica que depende de ellos
* **Id:** `egm-style-1-5`, `egm-structural-1-7`, `egm-design-1-6`. Relacionado con el hallazgo 3 de la etapa 5.
* **Líneas:** 16.
* **Problema:** siete textos en una sola línea, casi todos sin ubicación. La pantalla reconoce la pregunta de Brazada comparando la frase completa, y el plan no lo advierte.
* **Recomendación:** usar una tabla con las columnas "Texto" y "Dónde y cuándo aparece". Advertir la dependencia. En el código, construir la frase con una función compartida en `src/shared`.

## Hallazgos menores

| # | Id | Líneas | Problema | Recomendación |
| --- | --- | --- | --- | --- |
| 9 | `egm-design-1-8` | 30 | "Huevo con chorizo" puede quedar como "Huevo cocido" sin conflicto, y se pierden las kcal del chorizo. | Declararlo como límite aceptado; `Calculado con` lo deja ver. |
| 10 | `egm-design-1-9` | 7 | Comparar alias agrega consultas a D1 incluso si el nombre no menciona proteína. Comprobado en `resolveFood`. | Omitir la consulta cuando `proteinsOf(name)` esté vacío. |
| 11 | `egm-style-1-7`, `egm-structural-1-8` | 11, 18 | `0023` aparece sin nombre de archivo, motivo ni ruta de su script. La ruta del diseño no es un enlace. | Dar el nombre del archivo y el script; enlazar el diseño. |
| 12 | `egm-style-1-8` | 19, 28 | "Respuestas viejas" y "resultado en cola de una versión anterior" parecen el mismo caso. | Usar un solo nombre. |
| 13 | `egm-style-1-9` | 20 | "No tocar" no dice si se prohíbe cambiar el cálculo o la presentación. | Decir cuál. |
| 14 | `egm-style-1-6`, `egm-style-1-10` | 7, 26, 30 | Comparaciones incompletas: "cuando hay duda", "se empareja", "compartir una". | Completar cada frase. |
| 15 | `egm-style-1-11` | 3 a 24 | Etiquetas en inglés y contenido en español. | Traducirlas, salvo que la herramienta que ejecuta el plan las necesite. |
| 16 | `egm-structural-1-5` | 5 a 11 | Secciones en negrita en vez de encabezados. | Dejarlas si la plantilla del plan lo exige. |

## Lo que resistió la revisión

* El diseño evalúa alternativas y define cómo medir el umbral con las siguientes 20 comidas.
* Las cinco referencias de `Review Focus` coinciden con pruebas de las tareas citadas.

## Aclaración sobre la etapa 5

Al leer el diseño se confirma que dos hallazgos de `zoom_out_report.md` son reglas escritas a propósito, no descuidos del código:

* **Hallazgo 2 (gramos):** el diseño permite reemplazar gramos ajustados si la aclaración menciona una cantidad y la IA los cambió. Sigue sin cubrir el caso de una cantidad que habla de otro alimento.
* **Hallazgo 5 (porciones aprendidas):** el diseño excluye a propósito las filas con el alimento cambiado. No menciona que también excluye estimaciones válidas hechas después de una aclaración.
