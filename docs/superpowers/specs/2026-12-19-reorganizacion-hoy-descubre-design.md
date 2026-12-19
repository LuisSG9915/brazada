# Reorganización: lo vital en Hoy, Descubre gráfico

Fecha: 2026-12-19. Estado: pendiente de aprobación.

## Intención y por qué

Una persona nueva no encuentra funciones que existen, y varias viven en lugares que no corresponden: Respiración y Sueño están en Progreso, aunque no son avances. Se quiere que cada función esté donde uno la buscaría, y que Descubre sea más gráfico, como Huawei Health u Otterlife.

Dicho por el usuario: lo de Progreso se queda en Progreso, los ajustes se quedan en Ajustes (Perfil), y las funciones vitales (respiración, frecuencia cardiaca, etc.) pueden ir en Hoy.

## Decisiones tomadas con el usuario

- Hoy muestra **«Tu cuerpo hoy»**: fila de anillos (opción A de los bocetos) con Sueño, FC en reposo, Respiración, Medicinas y Ciclo.
- Descubre es un **mosaico de iconos de color por grupo** (opción A), sin descripciones largas a la vista.
- «Tu semana», «Hallazgos» y «Plan» **no se repiten en Descubre**: ya están en Progreso.

## Metas

1. Lo vital se ve en Hoy de un vistazo y cada anillo abre su pantalla completa.
2. Progreso queda solo con avances y tendencias; Perfil, solo con ajustes.
3. Descubre sigue ayudando a descubrir lo que no está en otra pestaña, ahora con mosaico gráfico.
4. Cada función tiene un hogar claro, salvo atajos de lectura de la propia pestaña.

## No metas

- No se cambian datos, servidor, sincronización ni cálculos de sueño, FC o ciclo.
- No se quitan las tarjetas detalladas de Hoy (Descanso, Medicamentos de hoy); el anillo es el resumen y el atajo.
- Ajustes útiles (apariencia, recordatorios, Health Connect, seguridad) no pasan a Descubre; siguen en Perfil.
- No se cambia la barra inferior (Hoy · Descubre · Comer · + · Entrenar · Progreso).

## Anti-metas (sería un fracaso aunque funcione)

- Nada que parezca diagnóstico: sin semáforos, umbrales «normales/anormales» ni alarmas con FC o sueño. Solo el número y su contexto propio.
- Sin presión: la respiración y las medicinas no tienen metas ni rachas (la app ya evita puntuar la adherencia).
- Sin pérdida de descubribilidad: lo que aparece en Hoy solo si está activo (Medicinas, Ciclo) debe seguir descubrible en Descubre.

## Restricciones

- CSP en modo de bloqueo: sin atributos `style` ni scripts en línea. Los anillos se dibujan con SVG (`<circle>` con `stroke-dasharray` como atributo), no con `style`/`conic-gradient` en línea.
- Offline primero: todo sale de lo guardado en el teléfono (Dexie); sin llamadas nuevas a la red.
- Accesibilidad: objetivos ≥44 px, contraste ≥4.5:1 en texto y ≥3:1 en iconos y anillos, claro y oscuro, `prefers-reduced-motion`, foco visible, cada anillo como enlace con etiqueta completa para lector de pantalla (p. ej. «Sueño, puntuación 90, ver detalle»).
- Modo suave y perfil de menor de edad: se respetan las reglas actuales (Medidas oculta en modo suave; Medicamentos oculto en perfiles de menores).
- La app Android es un contenedor de la web desplegada: se publica con `npm run deploy` y los usuarios ven antes la versión anterior con el banner «Actualizar».

## Enfoques considerados

1. **Reordenar reutilizando lo existente (elegido).** Componente nuevo `VitalsStrip` en Hoy, Descubre rehecho como mosaico, y se quitan accesos de Progreso. Pocos archivos, sin tocar datos, fácil de probar.
2. Unificar todo en una sola pantalla «Salud» nueva con pestañas internas. Más cambios y una pestaña más; no encaja con la barra de seis botones ya existente.
3. Mover los atajos a un menú «Más» dentro de Perfil. Menos visible; va contra el objetivo de descubribilidad.

## El diseño

### Hoy: «Tu cuerpo hoy»

Fila horizontal de anillos de 64 px con etiqueta debajo, con desplazamiento horizontal y encaje al soltar (caben unos cuatro y medio en 330 px: se ve que hay más). Va debajo del resumen del día y antes de «¿Cómo te sientes?» (el constructor puede ajustar el punto exacto según el orden real en `src/web/screens/Hoy.tsx`).

| Anillo | Centro | Relleno | Abre | Cuándo aparece |
|---|---|---|---|---|
| Sueño | puntuación 0–100 de anoche | proporcional a la puntuación | `/sueno` | siempre; sin dato, «—» y anillo vacío |
| FC en reposo | lpm | sin relleno de progreso (solo anillo de color) | `/sueno` (donde ya se ven FC y VFC) | siempre; sin dato, «—» |
| Respiración | minutos de respiración registrados hoy | completo si hay ≥1 sesión hoy, vacío si no | `/respiracion` | siempre |
| Medicinas | «tomadas/activas» | proporcional | `/medicamentos` | solo con medicamentos activos y perfil no menor |
| Ciclo | «Día N» si hay estimación, si no «Registrar» | sin relleno | `/ciclo` | solo si hay registros de ciclo (el constructor reutiliza el criterio que ya use la pantalla Ciclo si existe uno) |

Colores propios por anillo, tomados de los tokens del tema (sueño verde, FC rojo suave, respiración azul, medicinas ámbar, ciclo violeta), con el número en `--ink` sobre fondo sólido.

### Progreso

- Se quitan de la cuadrícula «Explora tu progreso»: Sueño, Preguntar a Tali, Ciclo menstrual y Respiración y descanso.
- Se quedan: Tu semana, Lo que vemos en tus datos y Tu plan de entrenamiento.
- Todo lo demás de Progreso queda igual (racha, nivel, 4 semanas, peso, travesías, insignias, calibración).

### Descubre

Se retira la sección «En progreso» y «Ajustes útiles». Mosaico de tres columnas, cada elemento un enlace con icono de color grande, título corto y la descripción de una línea solo para lector de pantalla (`aria-describedby` o texto visualmente oculto):

- **Registra más rápido:** Foto de comida, Dictar comida, Check-in, Cierra tu día.
- **Pregunta y entrena:** Preguntar a Tali, Prueba de ritmo en alberca.
- **Tu salud:** Ciclo menstrual, Medicamentos y suplementos, Medidas del cuerpo (oculto en modo suave).

«Ciclo» y «Medicamentos» están aquí porque en Hoy solo aparecen cuando están activos; sin este acceso nadie podría activarlos.

## Pendiente para quien construya (decisiones menores, mías)

- Punto exacto de inserción en Hoy y cómo se carga el dato de cada anillo reutilizando lo que ya calcula `Hoy.tsx`, `RestCard`, `MedsTodayCard` y `Ciclo.tsx`.
- Cómo decidir «ciclo activo» (ver tabla).
- Iconos: usar los de `src/web/components/Icons.tsx`; los emojis de los bocetos eran solo ilustración.
- Actualizar `test/web/descubre.test.tsx`, añadir pruebas del `VitalsStrip` y de la cuadrícula de Progreso; `npm run typecheck`, `npm test` y `npm run build`.
- Verificar en el teléfono (sin cuenta con medicinas ni ciclo, y con ambos) tras desplegar.

## Fuera de alcance, dicho al usuario

- Health Connect sigue viviendo solo en Perfil: una persona nueva en Android podría no verlo. No se resuelve aquí.
