# Corregir platillos mal identificados en fotos

Fecha: 2026-12-15 · Estado: propuesta para aprobación, contrastada con el código

## Por qué

Una foto de atún a la mexicana quedó registrada como "Muslo de pollo guisado" (220 g, confianza 0.62). Al repetir
el análisis 5 veces, la IA nunca dijo atún y solo una de sus 4 preguntas lo mencionó. La persona lo notó después,
en Hoy, cuando las kcal ya estaban contadas. El alcance viene de `concepts_brief.md`, aprobado el 2026-12-15.

## Metas

1. Si la IA duda de la proteína de un platillo, Brazada pregunta, aunque la IA no lo haga.
2. Después de cualquier foto se puede aclarar ("es atún") sin perder lo que la persona ya cambió.
3. Antes de guardar se ve qué alimento del catálogo da las kcal, si no es el que nombró la IA.
4. Un alimento elegido por parecido no puede tener otra proteína.
5. "Atún a la mexicana" existe en el catálogo.
6. Cambiar de alimento no altera lo aprendido sobre porciones, y queda guardado qué propuso la IA.

## No-metas

- Que la IA distinga atún de pollo en cualquier foto, o cambiar de modelo.
- Sugerencias basadas en correcciones anteriores: primero hay que juntar datos.
- Datos de bpm y de Health Connect.
- Corregir comidas ya guardadas.

## Anti-metas

- Cambiar un alimento sin que la persona lo pida.
- Bloquear el guardado con una pregunta.
- Pedir un toque extra cuando el platillo está bien.

## Qué ve la persona

```
┌─────────────────────────────────────────────┐
│ ¿Es correcto «Pollo guisado»?               │
│ Si no, escribe qué es.                      │
│ [ Ej. es atún            ] [Enviar]         │
│ Está bien                                   │
├─────────────────────────────────────────────┤
│ Pollo guisado en salsa de jitomate          │
│ Calculado con: Muslo de pollo guisado       │
│ [220] g   ×0.5  ×1  ×1.5                    │
│ 429 kcal · 55 g prot.    Cambiar alimento   │
└─────────────────────────────────────────────┘
```

Sin pregunta, aparece el enlace "¿Algo no es correcto?", que abre el mismo campo.

## Diseño

### 1. Pregunta por la proteína (servidor)

Nuevo `src/shared/protein.ts`, que reutiliza `fold` y `singular` de `food-query.ts`:

- `proteinsOf(texto)` devuelve los grupos que menciona: pollo, pavo, res, cerdo, pescado, mariscos, huevo y `carne`
  (genérico). Compara palabras completas: "fresa" no es "res".
- Sinónimos: bistec y arrachera son res; puerco, jamón, chorizo, tocino y carnitas son cerdo; camarón es mariscos;
  atún, salmón, tilapia, mojarra y sardina son pescado, y entre sí son distintos. "Jamón de pavo" es pavo.
- Lo negado no cuenta: "Enchiladas sin carne" no menciona proteína.
- `proteinConflict(nombre, alimento)` es verdadero solo si **ambos** mencionan proteína y no comparten ninguna.
  `carne` es compatible con res y cerdo, y `pescado` con cualquier pescado, en los dos sentidos.

En `parseMeal`, si hay foto, no es una aclaración y `question` viene vacía, se busca entre los alimentos visibles el de
menor confianza que cumpla: menciona proteína, confianza menor a `PROTEIN_ASK_BELOW = 0.7` y su proteína no está en la
nota de la persona. Si existe, `question` pasa a ser: `¿Es correcto «{nombre}»? Si no, escribe qué es.`

La pregunta que haga la IA se respeta. Tras una aclaración no se vuelve a preguntar por esta regla. La pregunta no usa
otra llamada a la IA. Responder usa un uso de la cuota diaria, o dos si la primera respuesta de la IA es inválida.

### 2. Aclarar siempre, sin perder cambios

**Cuándo aparece.** El formulario se muestra si hay pregunta o si la persona abre "¿Algo no es correcto?". El enlace
aparece al registrar una comida nueva, cuando los alimentos salieron de la foto que sigue en pantalla: se guarda qué foto
se analizó y se compara. Al editar una comida guardada no aparece. "Está bien" cierra la pregunta de Brazada; en las
preguntas de la IA, que pueden ser de otro tema, el botón dice "Omitir".

**Qué cambió la persona.** `EditItem` agrega `food_picked` (eligió o agregó el alimento) y `grams_touched` (escribió
gramos, eligió una porción o usó Menos/Más). `grams_source` no sirve para esto: también vale `persona` por defecto.

**Cómo se empareja.** Cada previo enviado lleva `ref`, y la pantalla guarda a qué `key` corresponde. La IA devuelve `ref`
en `items` y en `hidden_additions`, o `null` si es nuevo. Si falta, se empareja por nombre igual, usando cada previo una
sola vez. Nueva función pura `mergeRefined`, que solo usa la aclaración; "Analizar foto" e "Interpretar" siguen
reemplazando la lista:

| Caso | Alimento | Gramos |
|---|---|---|
| Elegido o agregado por la persona, o es receta | Se conserva siempre | Regla de gramos |
| Mismo nombre | Se conserva | Regla de gramos |
| Nombre distinto | Entra el nuevo | Regla de gramos |
| Nuevo, sin previo | Se agrega | Los nuevos |
| Previo que la IA ya no devuelve | Se quita, salvo que la persona lo haya elegido, agregado o ajustado | Sin cambio |

**Regla de gramos:** entran los nuevos, salvo que la persona los haya tocado. Si los tocó, se conservan, a menos que la
aclaración mencione una cantidad ("eran 150 g") y la IA los haya cambiado.

**Mientras se espera** la respuesta, el editor queda deshabilitado. La nota, la pregunta, la foto guardada y la lista
cambian solo si la aclaración salió bien. Una respuesta sin alimentos cuenta como fallida. La respuesta escrita se
conserva para reintentar y el campo acepta 200 caracteres, lo mismo que el servidor.

**Foto:** una aclaración no vuelve a subir la imagen; se conserva la que ya se guardó.

### 3. Mostrar el alimento usado

`ParsedItem` agrega `food_name`. El editor muestra "Calculado con: X" si, sin acentos ni mayúsculas, difiere del nombre
mostrado. Al elegir otro alimento desaparece.

### 4. No aceptar otra proteína

`resolveFood` sirve a foto, texto, voz y adiciones ocultas; la regla aplica a todos.

- Se descarta el `match_id` de la IA si hay `proteinConflict` con el nombre o los alias del alimento.
- La búsqueda por parecido pide 5 resultados y descarta los que tengan conflicto. Prefiere los que comparten proteína y
  después los que no mencionan ninguna; dentro de cada grupo respeta el orden de parecido.
- Si no queda ninguno, sale como `sin_coincidencia` y la persona elige, como hoy.
- La búsqueda por texto no cambia: ya exige todas las palabras.

Los alias se cargan solo para esos candidatos; las respuestas de las demás búsquedas no cambian.

### 5. Catálogo

"Atún a la mexicana", 210 g, 1 plato: Atún en agua drenado 120, Jitomate 60, Cebolla 25, Chile serrano 5, Aceite vegetal
(soya) 8. Da unas 196 kcal y 24 g de proteína por plato. Son estimaciones de cocina casera, como las demás recetas.
Alias: atún guisado, guisado de atún, atún con jitomate.

Va en un archivo nuevo, `data/mx-recipes-2.csv`, y en la migración `0027_mx_recipes_2.sql`. `buildMxSql` recibe el
encabezado y las correcciones de alias como opciones, para no repetir en `0027` las de `0023`; `0023` queda idéntica.
"Atún" solo debe seguir dando "Atún en agua drenado". El índice por parecido lo recoge el cron existente.

La instrucción de la IA sobre platillos conocidos agrega los guisados "a la mexicana", para no sumar el aceite dos
veces. El ejemplo de la nota pasa a ser "Ej. es atún, sin aceite".

### 6. Guardar lo que propuso la IA

Migración `0028_ai_original.sql`: `meal_items.ai_name` y `meal_items.ai_food_id`, ambas opcionales.

- Guardan el **primer** análisis: no cambian al elegir otro alimento ni al aclarar.
- `ai_name` se recorta a 200 caracteres antes de guardar, el mismo tope del esquema: un nombre largo no debe hacer que se
  rechace el alimento al sincronizar.
- Entran en `mealItemSchema` y en `KEEP_IF_NULL`, para que una pantalla que no las conoce no las borre.
- Repetir una comida o usar una plantilla no las copia, para no contar el mismo error dos veces.
- La calibración solo usa filas con `ai_name` vacío (anteriores) o con `ai_food_id` igual a `food_id`.

## Enfoques considerados

- **Regla en el servidor más aclaración (elegido):** no depende de que la IA decida preguntar, no agrega llamadas y
  se puede probar sin IA. A cambio, hay que mantener una lista corta de proteínas.
- **Solo cambiar la instrucción de la IA:** es el cambio más chico, pero la IA ya pregunta de forma irregular.
- **Pedir a la IA alternativas para mostrarlas como botones:** es más rápido de responder, pero en las pruebas casi
  nunca pensó en atún.

## Compatibilidad

- `food_name`, `ref` y los campos nuevos son opcionales en la pantalla: los resultados guardados en cola no los traen.
- `ref` mal formado cuenta como `null` y no tira el análisis.
- Sin conexión la aclaración queda deshabilitada, como hoy; "Cambiar alimento" sigue disponible.
- Orden de despliegue: migraciones, luego Worker y web.

## Pruebas

- `protein.ts`: "fresa" no es res; atún contra "Muslo de pollo guisado" es conflicto; "Chilaquiles con pollo" contra
  "Chilaquiles", "Taco de res" contra "Taco de carne" y "tinga" contra "Tinga de pollo" no lo son.
- Pregunta: pollo 0.62 la genera; 0.75 no; cebolla 0.4 no; una nota con "pollo" no; una aclaración no; la pregunta de la
  IA se conserva.
- `resolveFood`: descarta el parecido y el `match_id` con otra proteína. "Atún a la mexicana" da `mx_atun_mexicana` y
  "atún" da `usda_173709`.
- `mergeRefined`: cada fila de la tabla, "eran 150 g" con el mismo nombre, nombres repetidos y `ref` ausente.
- Pantalla: el enlace aparece tras una foto y no si se cambió sin analizarla; un alimento elegido a mano sobrevive
  aunque la IA lo renombre; una aclaración fallida no cambia la lista ni duplica la nota al reintentar.
- Sincronización: una edición con `null` no borra `ai_name`, y un nombre largo sí sincroniza.
- Calibración: no cuenta un alimento cambiado, ni uno que la IA no encontró y la persona eligió.
- `0027` coincide con su archivo y las pruebas actuales siguen pasando, incluida la que fija `0023`.

## Cómo se mide

En las siguientes 20 comidas con foto:

- Platillos corregidos: se consultan comparando `ai_food_id` con `food_id`.
- Equivocados sin corregir y preguntas innecesarias: se cuentan a mano. No se guarda cuándo salió una pregunta.

Con eso se ajusta 0.7. Con 4 o más equivocados de 20, se prueba otro modelo de visión.
