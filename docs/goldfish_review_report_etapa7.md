# Goldfish Annotated Review Report

**Status:** resolved. Aplicadas las 13 correcciones. Pendiente: hallazgo 2 (aprobación del diseño).

**Target:** `docs/superpowers/plans/2026-12-15-correccion-de-platillos.md` (líneas 1 a 33)
**Origen:** `critic_report.md`, ronda 1.

16 hallazgos: 1 por decidir (ESCALATE), 13 con corrección propuesta (PROPOSE FIX), 2 sin cambio (DECLINE), 0 rechazados (CONTEST).

Las correcciones solo cambian el plan. Dos hallazgos también sugieren cambios de código; están al final y no se aplican aquí.

Los enlaces "diseño" apuntan a `docs/superpowers/specs/2026-12-15-correccion-de-platillos-design.md`.

## Por decidir

### 2. El estado del diseño se contradice [`egm-design`] - Severidad: Major
*   **Líneas:** 11.
*   **Problema:** el plan dice "aprobado el 2026-12-15"; el diseño dice "propuesta para aprobación" en su línea 3.
*   ***Sugerencia:*** ESCALATE
*   ***Justificación:*** ningún archivo revisado demuestra cuál es correcto. Hace falta que lo confirme el autor.
*   ***Cambio según la respuesta:***
    *   Si se aprobó: cambiar la línea 3 del diseño a `Estado: aprobado el 2026-12-15, contrastado con el código`.
    *   Si no: quitar "(aprobado el 2026-12-15)" del plan.
    *   Sin respuesta: se conserva el texto actual de ambos.

## Correcciones propuestas

### 5. Faltan el problema, las no-metas, las alternativas y los riesgos [`egm-structural`, `egm-design`] - Severidad: Blocker según `egm-structural`, Major según `egm-design`
*   **Líneas:** 5 a 30.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Justificación:*** las respuestas existen en el diseño, pero el plan no lo dice. Se enlazan en lugar de copiarlas. En `critic_report.md` este hallazgo aparece como mayor; aquí se muestra la severidad original de cada revisor.
*   ***Cambio:***
    *   Antes de la línea 5, insertar:
        > **Problema:** una foto de atún a la mexicana quedó registrada como "Muslo de pollo guisado" y la persona lo notó después, en Hoy, con las kcal ya contadas.
    *   Reemplazar la línea 11 por:
        > **Spec:** [diseño de la corrección de platillos](../specs/2026-12-15-correccion-de-platillos-design.md) (aprobado el 2026-12-15). Ahí están las [no-metas](../specs/2026-12-15-correccion-de-platillos-design.md#no-metas), los [enfoques considerados](../specs/2026-12-15-correccion-de-platillos-design.md#enfoques-considerados) y [cómo se mide](../specs/2026-12-15-correccion-de-platillos-design.md#cómo-se-mide). Se descartó cambiar solo la instrucción de la IA, porque ya pregunta de forma irregular.
        >
        > **Fuera de alcance:** mejorar el reconocimiento de la IA y corregir comidas ya guardadas.
    *   Después de `Review Focus`, agregar:
        > ## Límites conocidos
        >
        > - 0.7 es un supuesto basado en una sola foto. Se ajusta con las siguientes 20 comidas con foto.
        > - Una proteína que no está en la lista de sinónimos no genera pregunta ni conflicto.
        > - Un error con confianza de 0.7 o más no genera pregunta. La persona puede notarlo con `Calculado con` y corregirlo con `¿Algo no es correcto?`.
        > - Un platillo con dos proteínas puede quedar con un alimento que solo tiene una: "Huevo con chorizo" como "Huevo cocido". `Calculado con` lo deja ver.

### 1. El plan se presenta como pendiente, pero el trabajo ya existe [`egm-design`] - Severidad: Major
*   **Líneas:** 3, 18 y 21.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Justificación:*** comprobado: los commits `863e90d` a `8e5fee4` están en `main`. No se marcan las casillas, porque no hay registro de que se ejecutara cada paso, como la prueba manual de la Tarea 8.
*   ***Cambio:*** reemplazar la línea 3 por:
    > **Estado:** implementado en `main` el 2026-12-15 (commits `863e90d` a `8e5fee4`). Este plan queda como registro: no volver a ejecutar las tareas. Las casillas no se marcaron durante el trabajo. El código se apartó del texto en algunas reglas; si difieren, vale el código. Falta confirmar los pasos de producción del final.

### 3. El objetivo promete más de lo que hace la regla [`egm-design`, `egm-style`, `egm-structural`] - Severidad: Major
*   **Líneas:** 5, 7 y 15.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Cambio:***
    *   Línea 5:
        > **Goal:** que Brazada pregunte cuando la IA duda de la proteína de un platillo en una foto, y que siempre se pueda aclarar después de una foto, antes de guardar y sin perder lo que la persona ya cambió.
    *   Línea 15:
        > - Se pregunta por la proteína si `confidence` es menor que `PROTEIN_ASK_BELOW = 0.7`. La pregunta nunca bloquea Guardar.

### 4. El encabezado no anuncia cambios que van más allá de las fotos [`egm-design`, `egm-structural`] - Severidad: Major
*   **Líneas:** 7 y 24 a 30.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Cambio:***
    *   Línea 7:
        > **Architecture:** una función compartida reconoce proteínas en un nombre. El Worker la usa para preguntar, solo en fotos, cuando la confianza es baja. También la usa para descartar alimentos del catálogo con otra proteína, elegidos por la IA o por parecido; esto aplica a foto, texto, voz y adiciones ocultas. La pantalla fusiona cada aclaración con la lista actual mediante una función pura. Cada alimento guardado conserva lo que la IA propuso primero, y los alimentos cambiados dejan de contar para las porciones aprendidas. Se agrega "Atún a la mexicana" al catálogo.
    *   Agregar a `Review Focus`:
        > 6. Texto o voz con conflicto de proteína: el alimento sale como `sin_coincidencia` si no queda otro candidato. La regla está en `resolveFood`, común a todas las entradas. Prueba en Tarea 3.
        > 7. Alimento cambiado por la persona: sus gramos no alteran las porciones aprendidas. Prueba en Tarea 5.

### 6. No queda claro qué cambios de la persona se conservan [`egm-style`, `egm-design`] - Severidad: Major
*   **Líneas:** 5 y 17.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Justificación:*** el texto coincide con la regla de gramos del diseño §2. Queda sin decidir si hace falta un aviso cuando la aclaración contradice un alimento elegido.
*   ***Cambio:*** línea 17:
    > - Una aclaración nunca cambia un alimento que la persona eligió o agregó. Los gramos que la persona ajustó se conservan, salvo que la aclaración mencione una cantidad y la IA los haya cambiado.

### 7. "La persona" nombra dos papeles [`egm-style`] - Severidad: Major
*   **Líneas:** 22.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Justificación:*** la línea 496 está fuera del rango, pero repite el mismo uso y conviene cambiarla junto con esta.
*   ***Cambio:***
    *   Línea 22:
        > - Aplicar migraciones en producción y desplegar queda fuera de las tareas: requiere la aprobación del responsable del repositorio.
    *   Línea 496:
        > ## Después de las tareas (con aprobación del responsable del repositorio)

### 8. Los textos exactos no dicen dónde van ni que hay lógica que depende de ellos [`egm-style`, `egm-structural`, `egm-design`] - Severidad: Major
*   **Líneas:** 16.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Cambio:*** reemplazar la viñeta por la siguiente y poner la tabla después de la lista:
    > - Los textos de la interfaz son exactos (tabla de abajo). La pantalla reconoce la pregunta de Brazada comparando la frase completa: si cambia, debe cambiar igual en el Worker y en la web.
    >
    > | Texto | Dónde y cuándo aparece |
    > |---|---|
    > | `¿Es correcto «{nombre}»? Si no, escribe qué es.` | Pregunta de Brazada, generada por el Worker |
    > | `Está bien` | Botón que cierra la pregunta de Brazada |
    > | `Omitir` | Botón que cierra una pregunta de la IA |
    > | `¿Algo no es correcto?` | Enlace después de una foto, cuando no hay pregunta |
    > | `Calculado con: {alimento}` | En cada alimento, si el del catálogo tiene otro nombre |
    > | `Ej. es atún, sin aceite` | Ejemplo en la nota, que se escribe antes de analizar |
    > | `Ej. es atún` | Ejemplo en la aclaración, que se escribe después de analizar |

### 9. "Compartir una" acepta un error sin declararlo [`egm-design`] - Severidad: Nit
*   **Líneas:** 30.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Cambio:*** cubierto por `Límites conocidos` (hallazgo 5) y por la nueva línea 30 (hallazgo 14).

### 10. No se menciona el costo de las consultas adicionales [`egm-design`] - Severidad: Nit
*   **Líneas:** 7.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Cambio:*** agregar a `Límites conocidos`:
    > - Comparar con los alias agrega hasta dos consultas a D1 por alimento. Cada aclaración gasta un uso de la cuota diaria, o dos si la primera respuesta de la IA es inválida.

### 11. `0023` y su script aparecen sin nombre [`egm-style`, `egm-structural`] - Severidad: Nit
*   **Líneas:** 18.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Cambio:***
    > - Migraciones nuevas: `0027_mx_recipes_2.sql` y `0028_ai_original.sql`. No se edita ninguna anterior.
    > - `0023_mx_recipes.sql` debe seguir idéntica a lo que genera `scripts/build-mx-recipes.ts`.

### 12. Dos nombres para el mismo caso [`egm-style`] - Severidad: Nit
*   **Líneas:** 19.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Cambio:***
    > - Los campos nuevos son opcionales en la pantalla, porque la cola sin conexión puede contener resultados de una versión anterior.

### 13. "No tocar" es ambiguo [`egm-style`] - Severidad: Nit
*   **Líneas:** 20.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Cambio:***
    > - No cambiar cómo se calculan `confidence`, el rango de kcal ni sus márgenes.

### 14. Comparaciones incompletas [`egm-style`] - Severidad: Nit
*   **Líneas:** 26 y 30. La línea 7 queda cubierta por el hallazgo 4.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Cambio:***
    *   Línea 26:
        > 1. Dos alimentos con el mismo nombre en la lista: cada uno se empareja una sola vez con un alimento de la aclaración. Prueba en Tarea 6.
    *   Línea 30:
        > 5. Platillo con dos proteínas ("huevo con chorizo"): un alimento del catálogo se acepta si comparte al menos una. Prueba en Tarea 1.

## Sin cambio

### 15. Etiquetas en inglés y contenido en español [`egm-style`] - Severidad: Nit
*   **Líneas:** 3 a 24.
*   ***Sugerencia:*** DECLINE
*   ***Justificación:*** no afecta la comprensión y el plan queda como registro.

### 16. Secciones en negrita en vez de encabezados [`egm-structural`] - Severidad: Nit
*   **Líneas:** 5 a 11.
*   ***Sugerencia:*** DECLINE
*   ***Justificación:*** el bloque es corto y se lee completo de una vez.

## Cambios de código sugeridos, no incluidos

* Construir la pregunta de Brazada con una función compartida en `src/shared` (hallazgo 8).
* Omitir la consulta de alias cuando el nombre no menciona proteína (hallazgo 10).
