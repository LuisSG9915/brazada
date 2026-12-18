# Platillos mal identificados y frecuencia cardíaca en Brazada

* **Author:** LuisSG9915
* **Date:** 2026-12-15
* **Estado:** borrador para revisar. Nada de esto está programado.

## Overview

Brazada es, por ahora, de uso personal. Este documento reemplaza el plan de cuatro fases para ampliar Health Connect por dos proyectos separados:

* **A. Platillos:** que un platillo mal identificado en una foto se note y se corrija rápido. Va primero.
* **B. Frecuencia cardíaca:** ver más datos de bpm del reloj. Espera a que haya un uso concreto y a comprobar que los datos llegan al teléfono.

Salen de dos casos reales: una foto de atún a la mexicana que Brazada tomó como pollo, y una búsqueda de datos de bpm que Huawei Health sí ofrece.

## Analysis

Siete revisores independientes analizaron la idea leyendo el código. Después se consultó el registro de la comida en producción y se repitió el análisis de la foto. Nadie ha revisado el teléfono. Lo marcado como **inferencia** no está comprobado.

### A. Platillos

1. **Lo más probable es que la IA leyera pollo en la foto.** El registro de producción guardó "Muslo de pollo guisado", 220 g, confianza 0.62, más 8 g de aceite. En una copia local del catálogo, buscar "pollo guisado" o "pollo en salsa" da justo ese alimento; buscar "atún a la mexicana" no da nada. El autor notó el error después, en Hoy, pero el nombre que dio la IA ese día no se guarda. Al repetir el análisis de la misma foto 5 veces, sin nota, la IA nunca dijo atún:

   | Intento | Platillo | Confianza | Pregunta |
   |---|---|---|---|
   | 1 | Guiso de carne deshebrada | 0.55 | ¿Pollo, res o cerdo? |
   | 2 | Guisado de pollo deshebrado | 0.50 | ¿Pollo u otra carne? |
   | 3 | Guisado de carne de cerdo | 0.45 | ¿Cerdo, res o pollo? |
   | 4 | Pollo guisado | 0.55 | ¿Pollo y no atún o carne deshebrada? |
   | 5 | Pollo guisado en salsa de jitomate | 0.62 | Ninguna |

   El intento 5 repite los 220 g, la confianza y los 8 g de aceite del registro original. En la foto, el atún desmenuzado en salsa se confunde fácilmente con pollo.
2. **Un nombre acertado puede llevar calorías de otro alimento.** El catálogo no tiene "atún a la mexicana". La búsqueda por texto exige todas las palabras y no encuentra nada. Es un problema aparte, que no parece explicar el caso del atún. Cuando pasa, se usa el alimento más parecido por significado, sin comprobar la proteína y sin avisar. Podría ser "Bistec a la mexicana" (inferencia).
3. **Preguntar solo cuando la IA duda no resuelve un error hecho con seguridad.** En este caso la confianza fue 0.62, y en las 5 repeticiones nunca pasó de 0.62, así que una pregunta por debajo de 0.7 habría saltado siempre. Es una sola foto: no valida ese límite. La IA ya pregunta por su cuenta 4 de 5 veces, pero solo una mencionó atún: la respuesta debe permitir escribir otra proteína. El cuadro para aclarar aparece solo si la IA hizo una pregunta. Además, su nivel de confianza mezcla qué alimento es con cuánto pesa.
4. **No hay historial de correcciones.** Al cambiar el alimento se pierde lo que propuso la IA. El historial empezaría el día en que se guarde ese dato.
5. **Error existente: corregir el platillo ensucia el aprendizaje de porciones.** Al cambiar pollo por atún se conservan los gramos estimados para el pollo, y luego cuentan como muestra de atún.
6. **Aclarar puede borrar cambios hechos a mano.** La aclaración envía solo nombres y gramos, y la respuesta reemplaza toda la lista.

### B. Frecuencia cardíaca

1. **Falta un uso.** Copiar lo que ya muestra Huawei Health no justifica mantenerlo.
2. **Falta comprobar los datos.** Pasan de Huawei Health a Health Sync y de ahí a Health Connect. El código no permite saber si llegan lecturas de todo el día.
3. **Una parte ya existe.** Hoy muestra la FC media y máxima de cada entreno, y las zonas si vinieron de una captura. Está en "Datos del reloj" y solo con el modo detalle, que viene desactivado. La FC en reposo está en Sueño.
4. **Guardar zonas calculadas cambiaría las sugerencias de entreno.** La carga usa las zonas antes que el esfuerzo percibido cuando el entreno no trae una carga explícita.

### Contradicciones y cómo resolverlas

| Contradicción | Resolución |
|---|---|
| La IA debería avisar cuando falla, pero puede fallar con seguridad | Quien detecta el error es la persona: opción de corregir siempre disponible después de una foto |
| Menos errores contra más toques | Una comida bien identificada no pide ningún toque extra |
| Mostrar el alimento usado contra llenar la pantalla | Mostrar "Calculado con: X" solo si difiere del nombre de la IA |
| Aprender de correcciones contra no tener historial | Primero guardar lo propuesto; sugerir solo cuando una corrección se repita |
| Ver más bpm contra guardar miles de lecturas | Leer resúmenes por hora en el teléfono al abrir la tarjeta, sin subirlos al servidor |

**Resultado ideal:** un platillo bien identificado se guarda igual que hoy. Uno mal identificado se nota antes de guardar y se corrige en la misma pantalla.

## Goals vs. Non-Goals

* **In-Scope Goals:**
  * No aceptar por parecido un alimento con otra proteína: si no hay uno adecuado, pedir que la persona elija.
  * Mostrar qué alimento del catálogo se usó cuando difiere del nombre de la IA.
  * Poder aclarar después de cualquier foto, sin perder cambios hechos a mano.
  * Agregar "Atún a la mexicana" al catálogo.
  * Guardar qué propuso la IA cuando se cambia el alimento, y excluir esos casos del aprendizaje de porciones.
  * Comprobar en el teléfono qué lecturas de bpm llegan a Health Connect.
* **Out-of-Scope Non-Goals:**
  * Agua, composición corporal, oxígeno, temperatura, presión, glucosa y mindfulness.
  * Publicación en Play Store.
  * Garantizar que la IA distinga atún de pollo en cualquier foto.
  * Copiar las pantallas de Huawei Health.

## Alternatives Weighed

Las propuso o descartó la revisión, no el autor.

* **Depender solo de la confianza de la IA para preguntar:** se usa como apoyo, no como única vía. No detecta errores hechos con seguridad y mezcla identidad con peso.
* **Preguntar siempre por la proteína:** agrega un paso a todas las comidas correctas.
* **Cambiar pollo por atún automáticamente según el historial:** una corrección dañaría comidas que sí son de pollo.
* **Botones con proteínas alternativas desde el inicio:** dependen de que la IA proponga la correcta, y eso no se ha probado. Quedan para después de medir.
* **Ampliar mucho el catálogo para mejorar la lectura de fotos:** la IA recibe solo hasta 50 alimentos frecuentes, no el catálogo. Ayuda a las calorías, no a reconocer la foto.
* **Guardar todas las lecturas de bpm en el servidor:** agrega almacenamiento y exposición de datos sin una función que los necesite.
* **Guardar zonas calculadas en el campo actual:** cambiaría la carga de entreno sin avisar.
* **No hacer nada:** ya se puede agregar una nota a la foto y usar "Cambiar alimento", pero seguiría oculto qué alimento se usó para las calorías.

## Key Decisions & Staging for Next Steps

Propuesta pendiente de aprobación del autor.

| Fase | Trabajo | Termina cuando |
|---|---|---|
| 0. Diagnóstico | Terminado: registro revisado y foto analizada 5 veces | Cumplido: la IA no reconoció el atún en ninguna |
| 1. Corregir rápido | Aclarar siempre después de una foto, preguntar por la proteína si la confianza es menor a 0.7, agregar el platillo, mejorar el ejemplo de la nota, mostrar el alimento usado y no aceptar uno parecido con otra proteína | El atún a la mexicana usa su propio alimento y un error se corrige sin salir de la pantalla |
| 2. Guardar correcciones | Guardar nombre y alimento propuestos por la IA; excluir alimentos cambiados del aprendizaje de porciones | Una corrección se conserva al sincronizar y ya no altera las porciones |
| 3. Sugerencias del historial | Solo si los conteos lo justifican; sugerir, nunca cambiar automáticamente | Hay menos platillos equivocados sin preguntas inútiles frecuentes |
| B. bpm | Documento aparte, solo si pasa las tres condiciones | Los valores coinciden con Health Connect, los huecos se ven y la carga de entreno no cambia |

**Condiciones para B, en orden:**

1. Nombrar algo que harías distinto al ver los bpm.
2. Confirmar que lo que ya existe no basta.
3. Ver en Health Connect lecturas fuera de los entrenos durante varios días.

**Cómo medir A:** contar platillos principales equivocados en las últimas 20 comidas con foto y en las 20 siguientes. Los umbrales son criterios prácticos, no estadística:

* 0 o 1 de 20: basta con las fases 1 y 2.
* 4 o más de 20: probar otro modelo de visión.

**Cuidados al programar:**

* Agregar el platillo en un archivo y una migración nuevos. Cambiar `data/mx-recipes.csv` rompe pruebas que fijan 26 recetas.
* El nombre del alimento usado debe ser opcional: los resultados que esperan sin conexión no lo traen.
* No guardar bpm diarios en `wellness`: esa fila contaría como check-in.

## Preguntas abiertas para el autor

1. Respondida: "pollo" se vio después, en Hoy.
2. ¿Qué hiciste entonces: cambiaste el alimento, lo guardaste así o lo descartaste?
3. ¿Con qué otros platillos pasa y cada cuánto?
4. ¿Qué bpm buscabas: todo el día, en reposo o durante el entreno?
5. ¿Qué harías distinto después de verlos?
6. En Health Connect, ¿hay lecturas de frecuencia cardíaca fuera de tus entrenos?

## Evidencia en el código

* Nombre que se muestra al analizar: `src/worker/meals/parse.ts:282`. Nombre en Hoy: `src/worker/day/summary.ts:144`.
* Elección del alimento: `src/worker/meals/parse.ts:197-198`, `src/worker/foods/routes.ts:21-25`, `src/worker/foods/semantic.ts:9`.
* Aclaración: `src/web/screens/NuevaComida.tsx:303`, `:398-400`, `:957`.
* Cambio de alimento: `src/web/components/ItemEditor.tsx:138-142`. Aprendizaje de porciones: `src/worker/meals/calibration.ts:53-58`.
* Lectura de bpm: `src/web/health-connect.ts:179-180`. Datos del reloj en Hoy: `src/web/screens/Hoy.tsx:578-597`.
* Carga por zonas: `src/shared/load.ts:80-87`.
