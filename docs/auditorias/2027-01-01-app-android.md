# Auditoría de Tali Fitness en Android (1 de enero de 2027)

Samsung Galaxy Z Flip5 (SM-F731B), APK 1.12 (13) compilado desde `856ebdc` e instalado con `adb install -r`, sin borrar datos.

## Alcance

- **APK con la web de producción:** navegación y lectura. No guardé registros. Abrir Ejercicio probablemente generó una sugerencia nueva del coach y gastó un uso de IA de la cuenta.
- **Chrome del teléfono contra el servidor local, con cuenta de prueba:** alta, agua, check-in, una comida sin IA, un entreno y un corte de conexión con el servidor. No se registró peso. Estos guardados no se probaron dentro del APK.
- **No probado:** chat del coach, foto y dictado con IA, cerrar el día, respiración, buenas noches, medidas, ajuste de metas, hábitos, mi equipo, ficha y reproductor de ejercicios, temporizadores, rutina guiada, Health Connect en vivo, audífonos Bluetooth, tema claro y pantalla exterior del Flip.

## Rendimiento

| Medida | Resultado |
|---|---|
| Arranque en frío, actividad nativa (5 veces) | 235–243 ms |
| Arranque hasta ver las calorías (incluye la herramienta) | 828–1047 ms, mediana 866 ms |
| Memoria (PSS) | 217 MB la app y 147 MB el renderizador de WebView |
| Scroll en Hoy | percentil 90 de 19 ms; 23.91 % de cuadros con tirón según la medida antigua y 0.56 % según la nueva (a 120 Hz cada cuadro tiene 8.3 ms) |
| Hoy en reposo, con Tali visible | 120 cuadros por segundo sin parar |
| Ejercicio, primera apertura del día | tarjetas vacías más de 2 s y menos de 10 s; después, cerca de 1 s |

CPU en reposo, 20 s, en % de un núcleo:

| Pantalla | App | Renderizador |
|---|---|---|
| Hoy, con Tali visible | 73 | 56 |
| Hoy desplazado, sin cuadros nuevos | 18 | 58 |
| Progreso, sin cuadros nuevos | 11 | 37 |
| Perfil | 0.1 | 0.8 |

## Hallazgos

### Prioridad alta

1. **Batería.** La mascota tiene animaciones sin fin (`src/web/styles.css:2784-2802`) y Hoy redibuja a 120 cuadros por segundo. No lo explica todo: el renderizador sigue ocupado con Hoy desplazado y en Progreso, sin cuadros nuevos. Hay que perfilar, además de limitar la animación.
2. **El coach afirma algo falso.** «Para ti» dice que ayer hubo gimnasio. El historial no tiene nada el 31 de diciembre. El texto viene del modelo (`src/worker/suggestions/suggest.ts:1481`); no confirmé si lo inventó o si salió de una caché.
3. **Dos cifras de «series» para la misma semana.** Progreso suma 17 (glúteo 0); «Tu musculatura» muestra 37, 7 de 7 grupos y «Equilibrado». La musculatura reparte pesos parciales entre músculos y los presenta como series (`src/shared/muscle-volume.ts:392-405`).

### Prioridad media

4. **Agregar un alimento desde Buscar no da señal visible.** El alimento se añade fuera de la vista y la lista de resultados queda igual; el código solo lo agrega, sin aviso (`src/web/screens/NuevaComida.tsx:749-752`). Toqué dos veces y quedó duplicado.
5. **Progreso se desborda a lo ancho** en la cuenta real: la barra inferior se corre. Causa probable: la etiqueta «Metas calibradas · confianza baja» no puede partirse (`src/web/styles.css:646-660`, `src/web/screens/Progreso.tsx:501`). También sale cortada en «Tu semana».
6. **En Progreso el contenido pasa por debajo de la barra de estado** y se encima con el reloj. Puede tener la misma causa que el 5.
7. **El plan y la sugerencia no coinciden.** Hoy suma calorías por 60 min de natación planeados; «Para ti» propone unos 36 min.
8. **Jerga en «Para ti»:** Hooper, ACWR y RPE llegan a la persona, aunque el prompt los prohíbe en la explicación.
9. **Sonidos para dormir no tiene botón de apagar**, solo Pausar y Seguir (`src/web/screens/SonidosDormir.tsx:141`).
10. **«Ciclo menstrual» aparece en un perfil de hombre** (`src/web/screens/Descubre.tsx:63`).
11. **Nutrición sin señal de alerta.** Con objetivo de ganar músculo, el consumo registrado queda muy por debajo de la meta y no vi ningún aviso. Hay días sin registro y el peso subió en las últimas mediciones, así que es una mejora de producto, no un error comprobado.

### Prioridad baja

12. Menú Registrar: los botones flotan sin panel de fondo y el texto de atrás se ve entre ellos.
13. Medicinas: Hoy lista tomas con hora, pero las notificaciones no están concedidas. No vi un aviso en la parte visible de la pantalla.
14. Nuevo entreno: el error «Elige qué tan duro fue» sigue visible después de elegir. Apareció al pulsar Enter en Duración.
15. El promedio de comida de 7 días cuenta el día en curso, aún incompleto, en cuanto tiene una comida (`src/web/components/WeekBars.tsx:20-21`).
16. El calendario de 4 semanas no tiene fechas; las gráficas no rotulan la meta ni los ejes.
17. Formatos mezclados («1,300 m» frente a «2347») y dos definiciones de semana (lunes a domingo y últimos 7 días).

### Errores antiguos en «Estado de la app»

- Las pantallas que no cargaban el 28 de diciembre ya están corregidas en `b9658ca`.
- `Cannot read properties of undefined (reading 'startsWith')` en `/perfil` (19 de diciembre): no reproducido.

## Comprobado sin fallos

- Cálculo inicial de metas con la cuenta de prueba: calorías y proteína correctas.
- Comida y entreno: Hoy y Progreso reflejan los totales.
- Agua y check-in: las filas llegaron al servidor.
- Con el servidor inalcanzable, la app aceptó un registro de agua y mostró «No se pudo sincronizar»; tras reconectar, el servidor tenía las 2 filas. El aviso siguió visible un rato; el montaje de prueba no permite concluir si es un defecto.
- Pausar y seguir un sonido con los botones del sistema, también en segundo plano, sin cierres (`df96be8`).

## Orden sugerido

Confianza en los datos (2 y 3), batería (1), registro de comida (4) y desbordamiento de Progreso (5 y 6).
