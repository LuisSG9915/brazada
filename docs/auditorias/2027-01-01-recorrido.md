# Recorrido como usuario de Tali Fitness (1 de enero de 2027)

Cuatro agentes de IA (Opus) recorrieron la app local tocando la pantalla a 412 px, con cuentas de prueba. No es una prueba con personas. No se tocó el código ni el teléfono. Los audios locales eran silencio y no se probó el APK.

Maquetas en [maquetas-2027-01-01](maquetas-2027-01-01/): `habitos.html`, `sonidos.html` y `postales.html`, cada una con su captura.

Las descripciones de los sonidos en la maqueta son provisionales, porque nadie escuchó los audios, y falta el aviso de que el sonido puede cortarse al bloquear la pantalla.

## Fallos que conviene corregir antes del diseño

«Comprobado» significa que además se revisó en el código. El resto de este informe son hallazgos de los agentes; revisé solo algunos.

| Fallo | Estado |
|---|---|
| «Eliminar» en Medicamentos borra con un toque, con su historial de tomas, sin confirmar ni deshacer (`Medicamentos.tsx`, `del`). | Comprobado |
| En un dispositivo nuevo, los hábitos se descargan pero la pantalla sigue vacía hasta volver a entrar: la sincronización no avisa (`HABITS_EVENT`). | Comprobado |
| Una medida guardada dos veces el mismo día se compara con el otro registro de ese día, no con la medición anterior (`body-measures.ts`). | Comprobado |
| Respirar corta el sonido para dormir sin aviso (`use-run.ts`). Es intencional; falta avisar y ofrecer reponerlo. | Comprobado |
| En un hábito de máximo sin registro, tocar + y luego − lo deja en 0 y cuenta como cumplido. | Visto por el agente |
| Archivar un hábito, volver a agregarlo y reactivar el viejo deja dos iguales. | Visto por el agente |
| El modo suave sigue mostrando insignias de días seguidos. | Visto por el agente |

## Hábitos

No se puede marcar ni corregir en su propia pantalla: solo informa y configura. Corregir un día de hace tres cuesta 6 toques. Las cajas «Cambiar» pesan más que los datos.

Propuesta (solo interfaz): la semana como selector de día, con el control en cada hábito; «Agregar» arriba, en una hoja; tres marcas (cumplido, anotado, sin registro). Enlazar el agua con Nutrición pide migración y servidor.

## Sonidos para dormir

Cuatro botones iguales, «Pausar» repetido, sin «Apagar» ni tiempo restante. El ritual de noche se rompe: respirar corta el sonido y al terminar no se vuelve a él. En tema claro las pantallas nocturnas deslumbran.

Propuesta (solo interfaz): reproductor con dibujo por sonido, tiempo restante, Apagar y +15 min; ritual conectado; pantallas nocturnas oscuras en ambos temas; tarjeta en Hoy desde las 21:00. Más sonidos piden archivos nuevos aprobados de oído; mezclarlos pide un APK nuevo.

## Tus postales

- Son tres contadores, como máximo, sin fecha (1 km, 1 entreno, 7 días con comida).
- «Guardar» solo anota un identificador en el teléfono: no hay dónde ver lo guardado y la cifra sigue cambiando.
- «Ver postal» solo añade una frase.
- Repiten lo que ya muestran Insignias y Travesías. No hay forma de compartir.

Propuesta: fusionar las tres secciones en una colección de hitos con fecha, calculada con el historial completo que ya guarda el teléfono (`db/history.ts`; esfuerzo medio). Quitar «Guardar», «Ver postal», la rejilla de insignias y las pendientes en gris. Compartir quedaría para después, y en el APK pide cambio nativo o servidor. Se descartó congelar las postales actuales (pide una entidad nueva y deja el duplicado) y quitarlas sin más.

## Otros apartados flojos

1. **Medidas:** cinco campos vacíos antes que los datos; no se puede corregir ni borrar.
2. **Medicamentos:** el alta va primero y no se puede marcar la toma ni editar.
3. **Tu semana (Perfil):** 13 desplegables y 4 casillas apilados.
4. **Metas:** dos formularios siempre abiertos; una meta superada no se ve cumplida.
5. **Progreso:** abre con una tabla de texto; «Tu fuerza» no tiene gráfica.
6. **Plan:** los programas son párrafos y no se ve qué toca el primer día.

Además, en Hoy el anillo Sueño dice «sin datos» aunque abajo aparecen las horas dormidas, y «Todo al día» sale con la proteína y una medicina pendientes.

Patrón común para 1, 2 y 4: primero lo que la persona ya tiene; agregar, en una hoja.
