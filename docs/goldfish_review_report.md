# Goldfish Annotated Review Report

**Status:** resolved. Aplicados los 6 bloques de correcciones. Pendiente: estado del diseño.

**Target:** `docs/superpowers/plans/2026-12-15-correccion-de-platillos.md` (líneas 59 a 525, más lo pendiente de la etapa 8 en las líneas 1 a 58)
**Origen:** `implementation_readiness_report.md` y `intermediate_zoom_out_report.md`.
El informe de la etapa 7 se conserva en `goldfish_review_report_etapa7.md`.

El plan queda como registro de un trabajo hecho. Por eso no se reescriben las tareas: se anotan las diferencias arriba y se corrige solo lo que puede confundir o lo que falta por hacer.

Resumen: 1 hallazgo por decidir, 6 bloques de correcciones propuestas, 16 hallazgos menores sin cambio, 0 rechazados.

Los defectos del código (A1 a A7) no se corrigen aquí. Dos de ellos, A3 y A5, se anotan como límites conocidos.

## Por decidir

### Estado del diseño [`egm-design`, `egm-zoom-out`] - Severidad: Major
*   **Líneas:** 13, contra la línea 3 del diseño.
*   **Problema:** el plan dice "aprobado el 2026-12-15"; el diseño, "propuesta para aprobación".
*   ***Sugerencia:*** ESCALATE
*   ***Cambio según la respuesta:***
    *   Si se aprobó: cambiar el diseño a "aprobado el 2026-12-15, contrastado con el código".
    *   Si no: quitar el paréntesis del plan.

## Correcciones propuestas

### B1 a B7. El plan no dice en qué se apartó el código [los tres revisores] - Severidad: Major
*   **Líneas:** 117, 243, 293, 309, 395 a 407, 425, 460, 461 y 477.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Justificación:*** una lista basta para un registro. También cubre C1, C3 y C4, y el hallazgo 1 de la etapa 8.
*   ***Cambio:*** en la línea 3, reemplazar "El código se apartó del texto en algunas reglas; si difieren, vale el código." por "El código se apartó del texto en las reglas de «Diferencias con el código»; ahí vale el código.". Después de `Límites conocidos`, agregar:
    > ## Diferencias con el código
    >
    > Las reglas vigentes están en `docs/especificacion.md` §5.1. El código se apartó de las tareas en esto:
    >
    > - **Tarea 1:** `carne` y `pescado` no cuentan si el nombre ya dice el animal. "Pechuga de pavo" es pavo. También se reconocen `bisteces` y `bisté`.
    > - **Tarea 3:** los alias del alimento solo se usan si su nombre no menciona proteína.
    > - **Tarea 4:** una aclaración sí guarda la foto cuando no hay alimentos previos.
    > - **Tarea 6:** si la IA repite los gramos enviados, no cuentan como estimación nueva. Con el mismo nombre, el alimento se conserva solo si tenía `food_id`. El aviso `sin_coincidencia` sigue al alimento y `gramos_fuera_de_rango`, a los gramos. Lo agregado a mano también marca `grams_touched`.
    > - **Tarea 7:** una respuesta se ignora si mientras tanto se abrió otra foto o lista. Guardar se deshabilita durante la espera. Solo el enlace exige que no haya `editId`; la pregunta sobre una foto nueva también se muestra al editar. Un alimento con `food_picked` deja de contar para la pregunta de Brazada.

### B8. `ref` repetido y fuera de rango comparten resultado [`egm-style`, `egm-comprehension`] - Severidad: Major
*   **Líneas:** 407.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Justificación:*** coincide con `mergeRefined`: lo que no se empareja por `ref` se intenta por nombre.
*   ***Cambio:***
    > | `ref` repetido | `es atún` | el primero usa el previo; el segundo se intenta emparejar por nombre con otro previo y, si no, cuenta como nuevo |
    > | `ref` fuera de rango | `es atún` | se intenta emparejar por nombre y, si no, cuenta como nuevo; no falla |

### B9. El paso no dice cuál es "la regla" ni explica la foto [`egm-style`] - Severidad: Major
*   **Líneas:** 311.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Cambio:***
    > La regla de §1 del diseño se evalúa sobre `res.data.items` con `visible: true`, después de validar la respuesta. No se pregunta si `sharesProtein(nota, nombre)` es verdadero. Con `refine` y alimentos previos, la foto no se guarda otra vez y la respuesta no trae `photo_key`.

### B10. El paso de producción no dice qué resultado se espera [`egm-style`] - Severidad: Major
*   **Líneas:** 525.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Cambio:***
    > 3. Repetir el análisis de la foto del atún. La IA nunca dijo atún en 5 intentos, así que volver a ver pollo no es un fallo. Si lo propone con confianza menor que 0.7 y no hace su propia pregunta, debe aparecer la de Brazada. Al aclarar `es atún`, la lista debe mostrar el atún.
    > 4. Corregir a mano la comida del 2026-12-15, que sigue registrada como pollo.

### Etapa 8, hallazgos 3 y 4: límites que faltan [`egm-zoom-out`] - Severidad: Major
*   **Líneas:** 51 a 55.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Justificación:*** incluye los hallazgos 4 y 5 de la etapa 5, que siguen abiertos.
*   ***Cambio:***
    *   Línea 51:
        > - 0.7 es un supuesto basado en una sola foto. Se ajusta con las siguientes 20 comidas con foto. Aclarar suele reemplazar la confianza original, así que hay que anotarla a mano antes de aclarar.
    *   Agregar:
        > - Una cantidad en la aclaración puede reemplazar los gramos ajustados de otro alimento: "y 2 tortillas" afecta a toda la lista.
        > - Solo `sin` cuenta como negación: la nota "no es pollo" evita la pregunta sobre el pollo.
        > - Si la aclaración cambia el alimento, los gramos que la persona corrija después no enseñan porciones, aunque la estimación ya fuera para el alimento correcto.

### Etapa 8, hallazgos 5 a 9: ajustes del encabezado [`egm-zoom-out`] - Severidad: Nit
*   **Líneas:** 15, 19, 26, 53 y 55. La repetición de "huevo con chorizo" se deja: una es una prueba y la otra, un límite.
*   ***Sugerencia:*** PROPOSE FIX
*   ***Cambio:***
    *   Línea 15:
        > **Fuera de alcance:** mejorar el reconocimiento de la IA y una función para corregir comidas ya guardadas.
    *   Línea 19:
        > - Se pregunta por la proteína si `confidence` es menor que `PROTEIN_ASK_BELOW = 0.7`, con las demás condiciones de §1 del diseño. La pregunta nunca bloquea Guardar.
    *   Línea 26:
        > - El trabajo se hizo en la rama `feat/correccion-platillos`, ya integrada en `main`.
    *   Línea 53:
        > - Un error con confianza de 0.7 o más no genera pregunta. La persona puede notarlo por el nombre del platillo o, si aparece, por `Calculado con`, y corregirlo con `¿Algo no es correcto?`.
    *   Línea 55:
        > - Cada aclaración gasta un uso de la cuota diaria, o dos si la primera respuesta de la IA es inválida.

## Sin cambio

| Hallazgos | Severidad | Motivo |
| --- | --- | --- |
| C2, C5 a C16 | Nit | Mejoran las instrucciones de tareas que ya se ejecutaron. |
| C17 | Nit | La línea 3 ya dice que las casillas no se marcaron. No hay registro de la prueba de 375 px. |
| Etapa 5, hallazgos 9 y 12 | Nit | El uso de `ai_name` está en `docs/especificacion.md`. Pedir más candidatos es un cambio de código. |

***Sugerencia para todos:*** DECLINE
