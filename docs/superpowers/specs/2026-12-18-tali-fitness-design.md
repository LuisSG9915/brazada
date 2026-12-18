# Tali Fitness: nombre, mascota y nuevo Hoy

Fecha: 2026-12-18 · Rama: `feat/tali-fitness` · Estado: pendiente de aprobación

## Intención

Brazada pasa a llamarse **Tali Fitness**. Tali, la nueva mascota, es el centro de la app. El diseño de referencia es un prototipo con tres propuestas (A Biométrico, B Copiloto IA, C Diorama Editorial) que Luis entregó el 2026-12-18.

Luis eligió **C con los datos de A** y pidió hacerlo más sólido donde se pueda. Lectura propia del porqué: una identidad cálida y adulta, sin perder precisión.

## Objetivos

1. Todo lo que ve la persona dice Tali Fitness (o Tali, donde el espacio es corto).
2. Hoy abre con un diorama que refleja el día real y, debajo, los números que importan.
3. Tali sustituye a la nutria en todas las pantallas, con 6 niveles y accesorios elegibles.
4. Toda la app comparte la paleta papel, terracota y olivo.

## Fuera de alcance

- Preguntas de aclaración pendientes en Hoy. Hoy no se guardan con la comida; requieren su propio diseño. Las de la captura no cambian.
- Modo oscuro completo. De noche solo cambia la escena.
- Bono "Día Equilibrado" y XP por evento.
- Cambio de dominio, de paquete Android o de base de datos.
- Desplegar a producción o publicar un APK: se pide aparte.

## Lo que haría fallar el rediseño

- Perder una función que Hoy ya tiene.
- Mostrar un dato inventado: un hallazgo sin evidencia, una energía sin datos o una meta inexistente.
- Que deje de funcionar sin conexión.
- Cerrar sesiones, invalidar passkeys o borrar preferencias.
- Que alguien baje de nivel o pierda el nombre que le puso a su mascota.

## Enfoques considerados

| Enfoque | A favor | En contra |
|---|---|---|
| A tal cual | Todo de un vistazo | Visualmente más común |
| B tal cual | Captura más rápida | La bitácora empuja los datos hacia abajo; depende de aclaraciones guardadas |
| C tal cual | Más carácter | Muestra menos datos |
| **C con datos de A (elegido)** | Carácter y precisión | La cabecera es más alta: hay que cuidar el espacio |

Para construirlo se conserva el código actual y se sustituye por capas: nombre, tokens, mascota y Hoy. Reescribir la interfaz desde cero pondría en riesgo funciones ya probadas sin aportar nada visible.

## 1. Nombre

**Cambia:** título y metadatos, manifest (`name: 'Tali Fitness'`, `short_name: 'Tali'`), `appName` de Capacitor, `app_name` y `title_activity_main` de Android, texto del widget, Login, Bienvenida, Privacidad (pantalla y `public/privacidad.html`), AvisoSalud, Compartir, Perfil, aviso de versión nueva, notificaciones, artista y álbum del audio, correo del código (asunto y nombre de `MAIL_FROM`), `rpName` de passkeys, coach (textos y prompt), reporte y nombres de los archivos exportados.

**No cambia**, porque son identificadores con estado:

- `app.brazada` (namespace, `applicationId`, clases Java): Android lo trataría como otra app.
- `brazada.lectal.app`, `WEBAUTHN_RP_ID` y `WEBAUTHN_ORIGIN`: las passkeys dejarían de servir.
- Nombres de Worker, D1, R2 y Vectorize.
- Claves `brazada.*` y `brazada_tz`, cachés del service worker, `brazada-sync`, tags de notificaciones, eventos `brazada:*`, `__brazadaBack`, `BRAZADA_URL`.

También se conserva el User-Agent de Open Food Facts. Una prueba recorre `src/`, `index.html`, `public/privacidad.html`, `capacitor.config.ts`, `wrangler.jsonc` y los recursos de Android, y falla si "Brazada" o "Braza" aparecen como texto visible; ignora comentarios, tipos y la lista explícita de identificadores anterior. La marca vive en una constante compartida para el código TypeScript.

**Nombre de la mascota:** el predeterminado pasa de "Braza" a "Tali". Un perfil que guarda exactamente "Braza" nunca se personalizó, así que se muestra "Tali". Cualquier otro nombre se respeta. No hace falta migración: se normaliza en `getMascotName` y en `cacheMascotName`, para que un "Braza" que llegue del servidor no se guarde como personalizado. Los textos que hoy dicen "Braza" (coach) usan "Tali"; "tu nutria" pasa a "tu Tali".

## 2. Sistema visual

Se cambian los valores de los tokens en `styles.css`, conservando los nombres, para que las demás pantallas hereden el estilo. Después se revisan los colores fijos en `Progreso.tsx` y `styles.css`.

| Uso | Valor |
|---|---|
| Fondo, papel | `#F7F3EB` |
| Tarjeta, crema | `#FFFDF9` |
| Superficie secundaria | `#EFECE3` |
| Borde | `#E5DEC9` |
| Texto | `#2D2A26` |
| Texto secundario | `#666057` |
| Terracota decorativa (rellenos, barras) | `#C85A32` |
| Terracota para texto y botones con texto claro | `#A3441F` |
| Olivo: entreno | `#4F6F52` |
| Tinta: descanso | `#3D405B` |

`#C85A32` no llega a 4.5:1 como texto sobre papel ni sobre crema; por eso hay dos terracotas. Los colores de alerta se mantienen distinguibles de la terracota mediante icono y texto, nunca solo por color. Los colores de las fases de sueño se conservan.

**Tipografía:** Fraunces (600) en títulos y en el hallazgo; Atkinson Hyperlegible en texto y cifras, con cifras tabulares. Fraunces se instala con `@fontsource`, sin CDN. Se retira Barlow Condensed. Texto mínimo: 12 px en etiquetas, 14 px en contenido. Áreas táctiles de 44 px o más.

**Iconos:** los SVG de `Icons.tsx`. No se usan emojis en las piezas nuevas. Los selectores de ánimo y check-in conservan los suyos.

## 3. Tali

Figura propia en SVG, la del prototipo: cuerpo de gota color crema, orejas de hoja y brote. Geometría base en el anexo. Sustituye el dibujo dentro de `Mascot`, que conserva `mood`, `size` y `name`. Nivel y accesorios se leen de un único hook, para que Tali se vea igual en todas las pantallas.

**Expresiones:** las siete actuales se reducen a tres caras: despierta, tranquila (descanso o sueño) y contenta. "Celebrando" añade el salto una sola vez, no en cada render.

**Movimiento:** flotación y orejas suaves; todo se detiene con `prefers-reduced-motion`.

### Niveles

La fórmula de XP no cambia: sale de los registros reales. Se conservan los umbrales actuales y se añade uno.

Hoy el XP puede bajar, porque 20 puntos por semana dependen de la racha semanal vigente. Para que romperla no quite nivel ni accesorios, el teléfono guarda el XP máximo alcanzado y el nivel usa ese valor. Es por dispositivo: al reinstalar se recalcula desde los registros. Quien hoy es nivel 5 "Leyenda" seguirá en nivel 5, que pasa a llamarse "Sólido".

Los totales vienen del servidor. Hoy usa los guardados y, con señal, los actualiza en segundo plano si faltan o tienen más de un día. Sin red no cuentan los registros aún sin sincronizar. Si nunca se han descargado, Tali aparece con su silueta base y no se muestra ningún nivel.

| Nivel | Nombre | XP | Aspecto que añade | Accesorios que desbloquea |
|---|---|---|---|---|
| 1 | Chispa | 0 | Silueta base | — |
| 2 | Brote | 150 | Brote | Lentes de natación, café de olla |
| 3 | Constante | 400 | Halo suave | Banda deportiva |
| 4 | En Ritmo | 800 | Marcas en el cuerpo | Mini mancuerna, gorro de chef |
| 5 | Sólido | 1500 | Segundo anillo | Antifaz de descanso |
| 6 | Leyenda | 3000 | Dorado y destellos | Corona |

Los accesorios anteriores (gorro, toalla, medalla) desaparecen con la nutria.

### Vestidor

Se abre al tocar a Tali en Hoy y también desde la tarjeta de nivel en Progreso. Muestra nivel, XP, lo que falta para el siguiente y los accesorios; los bloqueados indican su nivel. Se equipa como máximo uno por zona: cabeza (chef, corona), frente (banda, lentes, antifaz) y mano (café, mancuerna).

Sin elección previa, Tali lleva el accesorio más reciente de cada zona. Cada zona puede quedar vacía. Una elección explícita, incluida "ninguno", no se sustituye al desbloquear algo nuevo. La elección se guarda en el teléfono (`brazada.tali_gear`, un objeto con `cabeza`, `frente` y `mano`), no en la cuenta, y se borra al cambiar de cuenta, igual que el XP máximo. El diálogo usa los mecanismos existentes de foco y botón Atrás.

El widget admite nivel 6 (hoy se limita a 5) y Progreso deja de decir "de 5". El siguiente nivel puede anunciar dos accesorios.

## 4. Hoy

```
┌──────────────────────────────┐
│ ‹  Hoy  ›             Perfil │
│ ╭──────────────────────────╮ │
│ │   cielo · sol o luna     │ │
│ │ plato   ( Tali )  bandera│ │  escena
│ │ ~~~~~~~~ colinas ~~~~~~~ │ │
│ ╰─┬──────────────────────┬─╯ │
│   │Energía│Proteína│Faltan│  │  banda
│   └──────────────────────┘   │
│ Mensaje de Tali              │
│ Siguiente paso            ›  │
│ NUTRICIÓN      1,540 / 2,480 │
│ ▓▓▓▓▓▓░░░░   [Foto] [Añadir] │
│ ENTRENO        │ DESCANSO    │
│ ✦ Hallazgo                   │
│ Ánimo · Comidas · Entrenos   │
└──────────────────────────────┘
```

**Escena.** Amanecer de 5:00 a 11:59, tarde de 12:00 a 18:59, noche de 19:00 a 4:59, según la zona horaria de la persona; se actualiza al volver a la app. Los días pasados usan la tarde. Es decorativa para lectores de pantalla: el estado se anuncia en texto.

| Elemento | Aparece cuando |
|---|---|
| Plato con vapor | Hay al menos una comida |
| Banderín | Hay al menos un entreno registrado |
| Brotes | La persona reportó ánimo, fatiga, estrés o índice de Hooper ese día. El sueño del reloj por sí solo no cuenta. Aparecen al guardar el ánimo, sin recargar |

**Banda.** Energía (0–100, la estimación existente, no "readiness"), proteína consumida y meta, y kcal restantes. Sin dato muestra "—" con una nota breve; la acción la ofrece Siguiente paso, para no repetirla. Si se supera la meta dice "+120 sobre la meta", sin rojo. Cuando las kcal son un rango se conserva el "≈"; si la meta cae dentro del rango, la banda dice "Cerca" y Nutrición muestra el texto actual ("Estás cerca…"), sin una cifra falsa.

**Mensaje de Tali.** Las reglas actuales: con menos de 6 horas de sueño, primero la empatía. La racha aparece aquí.

**Tarjetas.**

- *Nutrición:* kcal, proteína y agua con sus barras; +250 ml y quitar último vaso; carbohidratos, grasa y micronutrientes plegados como hoy. Foto abre la cámara; Añadir abre la captura.
- *Entreno:* lo registrado; si no hay, el plan del día; si tampoco, la sugerencia. Con un entreno registrado, la acción baja a la lista de Entrenos; si no, abre la sugerencia. Nunca lo marca como hecho con un toque.
- *Descanso:* horas, puntuación, mini hipnograma y porcentaje por fase, como hoy, más el nivel de energía; abre el sueño o el check-in. El detalle de energía (notas, respiración y aviso de que no es diagnóstico) queda plegado en la misma tarjeta.
- Con menos de 360 px o con texto ampliado, Entreno y Descanso se apilan.

**Hallazgo.** El primero de `/api/progress/findings/:end`, guardado para verlo sin red. Sin hallazgos, la tarjeta no aparece. Se pide después de pintar el día y solo en la fecha de hoy. Mantiene la nota de que es un patrón, no una causa.

**Se conserva todo lo demás:** navegación por fecha, avisos de conexión y de registros rechazados, siguiente paso, consejo de combustible, meta de movimiento, colchón semanal, proyección del plan, ánimo, coach, lista de comidas con editar y quitar, lista de entrenos con quitar, datos del reloj y promedio de 7 días. El anillo `DayRing` sale de Hoy; la banda y las barras lo sustituyen.

**Barra inferior.** Igual que hoy. La hoja "+" añade "Foto de comida" y "Dictar comida" como primeras opciones. "Dictado rápido" se queda: sirve para entreno, agua y molestias. `/comida/nueva` acepta `?captura=foto` y `?captura=voz`: la primera abre la cámara; la segunda deja el dictado listo, sin grabar hasta que la persona toque. El parámetro se consume una sola vez, para que la cámara no se reabra al recargar o volver, y respeta la fecha elegida.

## 5. Iconos e imagen

Icono de la app, maskable, Apple touch, Android (mipmaps), splash e icono de tienda: Tali sobre papel, generados desde un único SVG del repositorio. Colores del manifest, `theme-color`, splash y widget alineados con la paleta.

## Estructura

- `src/shared/brand.ts`: nombre de la app.
- `src/shared/mascot.ts`: niveles, accesorios y zonas.
- `src/shared/scene.ts`: función pura que decide momento del día y elementos.
- `components/Mascot.tsx`: Tali.
- `components/Diorama.tsx`, `DayBand.tsx`, `NutritionCard.tsx`, `TrainingCard.tsx`, `RestCard.tsx`, `FindingCard.tsx`, `Vestidor.tsx`.
- La lectura de energía sale de `EnergyCard` a un hook que usan la banda, Descanso y el widget, para que se calcule una sola vez.

`Hoy.tsx` conserva la carga de datos y compone las piezas.

## Orden de entrega

1. Nombre.
2. Tokens y tipografía.
3. Tali, niveles y vestidor.
4. Hoy.
5. Captura directa, iconos y repaso de las demás pantallas.

Cada paso termina con typecheck, pruebas y build en verde, y su propio commit.

## Verificación

- Pruebas de niveles (nadie baja), normalización de "Braza", zonas de accesorios, escena por hora y por datos, banda sin metas o sin energía, hallazgo ausente y rutas de captura.
- Romper la racha semanal no baja el nivel; cambiar de cuenta borra accesorios y XP máximo.
- Las pruebas actuales de Hoy que comprueban funciones siguen pasando; solo se ajustan las que fijan la presentación anterior.
- Revisión en navegador a 360, 390 y 768 px: día vacío, completo, con sueño corto y sin conexión, en los tres momentos del día, con texto al 200 % y movimiento reducido.
- Contraste AA en texto y controles.

## A criterio de quien construye

Detalles de animación, espaciado, textos menores y cómo agrupar los estilos, dentro de lo anterior.

## Anexo: geometría del prototipo

Lienzo de Tali: `0 0 140 132`.

- Cuerpo: `M70 35 C95 35,108 56,106 82 C104 102,89 112,70 112 C51 112,36 102,34 82 C32 56,45 35,70 35 Z`; degradado `#FAF0E2` a `#E7BE96`, borde `#C59A74`. Leyenda: `#FFF4D4` a `#F0BD5E`, borde `#D97706`.
- Orejas (`#5E8D68`): `M49 48 C36 37,32 25,44 27 C52 28,55 39,53 47 Z` y `M91 48 C104 37,108 25,96 27 C88 28,85 39,87 47 Z`.
- Brote: `M70 34 C70 22,78 18,84 22 C80 28,74 30,70 34 Z` y `M70 34 C68 24,60 22,57 26 C62 30,66 31,70 34 Z`.
- Ojos en (57, 70) y (83, 70), radio 4.5, `#28221E`. Boca contenta: `M62 81 Q70 88 78 81`. Mejillas `#E8927C`.
- Halo: círculo en (70, 76), radio 46; segundo anillo, radio 54.

Lienzo del diorama: `0 0 390 185`.

- Colina trasera: `M0 142 Q105 98 220 132 T390 124 L390 185 L0 185 Z`. Frontal: `M0 154 Q145 124 265 148 T390 144 L390 185 L0 185 Z`.
- Cielo: amanecer `#F2B892` a `#FBE3CC`; tarde `#9EC1B0` a `#DFECE4`; noche `#232B45` a `#3C4A70`.
- Colinas: `#C9D5C4` y `#8FA88B`; de noche, `#2E3A54` y `#263344`.
- Plato en (56, 132), banderín en (296, 108), brotes en (116, 160) y (268, 158).
