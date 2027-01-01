# Bloque 2: sonidos para dormir y controles nativos en Android

Fecha: 2026-12-28. Estado: aprobado por Luis, con sus tres ajustes. Sin implementar. Sigue el contrato del [Bloque 1](2026-12-28-bloque-1-audio-design.md), apartado 8.

## Por qué

Faltan dos cosas para dejar HUAWEI Health+: dormir con sonidos que sigan toda la noche con el teléfono bloqueado, y pausar la rutina desde los audífonos.
La web no puede dar lo segundo en Android. En el teléfono de Luis (Android 16), con «Marea» sonando, el sistema no registró ninguna sesión multimedia de
Tali y las teclas llegaron a otra app de música.

## Qué incluye

1. Plugin `AudioEngine` con Media3, para dormir y para entrenar.
2. Pantalla «Sonidos para dormir», también en el navegador.
3. Controles de audífonos y pantalla bloqueada en rutinas y alberca.
4. APK nuevo: `versionCode 13`, `versionName "1.12"`.

No incluye: pistas nuevas, mezclar sonidos, despertador, iOS, ni mover la voz o la respiración a la parte nativa.

## Enfoques

- **Plugin propio con Media3 (elegido):** cumple el contrato que ya usa la web, da los controles del sistema y es la vía que documenta Android para
  sonar en segundo plano.
- Un plugin de audio de terceros: menos código, pero otro mantenimiento, y ninguno sigue la regla «pausar es pausar la rutina».
- `MediaPlayer` y sesión a mano: sin dependencias, pero hay que escribir foco, notificación, repetición sin corte y caché.

## 0. Primero, una prueba en el teléfono

Cuatro dudas pueden cambiar el diseño. Se responden antes de construir lo demás:

1. Con música nativa sonando, ¿los botones llegan a Tali y no a la otra app de música?
2. Con «Ninguna» y solo voz o pitidos de la web, ¿también llegan?
3. ¿La voz de la web suena encima de la pista nativa sin pausarla? Se mide con la pantalla encendida y otra vez **entre los minutos 2 y 3 con la pantalla
   bloqueada**, por si Android suspende el WebView pasado el primer minuto. Cuenta si cada clip suena a su hora, con menos de 1 s de retraso.
4. ¿Un sonido sigue una hora con el teléfono bloqueado y sin cargador?

- Se hace con una **app aparte**, `app.brazada.prueba` («Tali Prueba»), que convive con la real y no comparte datos, cuenta ni recordatorios. No depende de con
  qué llave esté firmada la app instalada. Se desinstala al terminar.
- Abre una página local mínima, sin cuenta, que usa el plugin y reproduce clips de voz.
- Instalarla pide permiso de Luis. Si falla la 1 o la 3, en cualquiera de sus dos mediciones, se detiene el bloque y se decide de nuevo. Si falla la 2, el control se ofrece solo con música.

### Resultados (29 de diciembre de 2026)

Teléfono de Luis, Android 16, WebView 159, Media3 1.11.2. **Las cuatro pasan: el diseño sigue.**

| Pregunta | Resultado |
| --- | --- |
| 1. Botones con música, bloqueado | Pausa, seguir, siguiente y anterior llegaron a la página. La otra app de música no cambió |
| 2. Botones con silencio y voz, bloqueado | Pausa, seguir y siguiente llegaron |
| 3. Voz encima, pantalla encendida | 6 clips en 1 minuto, 2 ms de retraso máximo, sin pausas |
| 3. Voz encima, bloqueado | 25 clips en 4 minutos, 40 ms de retraso máximo, sin pausas. Luis oyó música y voz a la vez |
| 4. Una hora bloqueado | Sonando en las 12 mediciones, una cada 5 minutos |

- Al pausar se soltó el wake lock de ExoPlayer. El servicio siguió en primer plano unos segundos después: hay que sacarlo y cerrarlo como dice el apartado 1.
- Al desconectarse unos audífonos Bluetooth, la pista se pausó y a la página le llegó una pausa, como si se tocara el botón.
- La app 1.11 instalada tiene la firma de la llave local: la 1.12 se puede instalar encima.
- El teléfono estaba en el cargador, con Android en modo «sin cargador» simulado. Falta medir la batería de verdad, en la noche de 8 horas.

## 1. Plugin nativo

Kotlin, en `android/app/src/main/java/app/brazada/`, con la misma convención que `RestTimer`:

- `AudioEnginePlugin.kt`: puente. Se registra en `MainActivity` antes de `super.onCreate()`.
- `AudioEngineService.kt`: `MediaSessionService` con un solo `ExoPlayer`. Tipo `mediaPlayback` y permiso `FOREGROUND_SERVICE_MEDIA_PLAYBACK`.
- `SleepFade.kt`: volumen de la bajada para dormir, puro y con pruebas JVM.
- Media3 **1.11.2** (`media3-exoplayer` y `media3-session`), la estable de hoy.

**Contrato:** los métodos y estados de `AudioEngineAdapter`, sin cambios. Emite `state`. Además, para rutinas y alberca:

```ts
// src/web/audio-engine/native.ts
setControls(c: { title: string; subtitle: string; playing: boolean } | null): Promise<void>;
onCommand(fn: (c: 'play' | 'pause' | 'next' | 'previous') => void): () => void;
```

- **Con controles puestos**, los botones no actúan sobre el reproductor: se mandan a la web, que pausa o sigue la rutina completa. Sin ellos (dormir), pausar y
  seguir actúan directo, aunque la web ya no exista.
- **«Ninguna» con «Controlar con audífonos»:** el plugin mantiene la sesión con silencio y toma el foco, como hace hoy la web en el navegador. Por eso el
  ajuste sigue avisando que pausa la música de otras apps, y sigue apagado al inicio.
- **Foco de audio:** lo maneja ExoPlayer. Una llamada o alarma pausa la pista y al terminar vuelve sola. Otra app de música la pausa y no vuelve: la rutina
  muestra el aviso que ya existe, con un texto que vale también para los audífonos: «Se pausó la música».
- **Dormir:** la bajada de 30 s y la hora de apagado corren en el servicio.
- **Tope de 8 horas:** «Toda la noche» se apaga a las 8 horas, con la misma bajada. El servicio lo aplica por su cuenta a cualquier sonido para dormir sin hora,
  aunque la web no la mande.
- **Batería:** la CPU se mantiene despierta solo mientras suena; al pausar se suelta en ese momento. El servicio conserva el primer plano 10 minutos
  en pausa, para que los audífonos puedan reanudar, y después se cierra. (Cambiado el 29 de diciembre de 2026, tras la revisión: antes lo dejaba enseguida.)
- **Audífonos desconectados:** `setHandleAudioBecomingNoisy(true)`. La pista se pausa y no sigue por el altavoz. Al entrenar, unos audífonos
  Bluetooth pueden mandar además una pausa como la del botón, y entonces se pausa la rutina completa. Se deja así: no se distingue de un toque.
- **Volumen con la voz:** la rampa corre en el servicio; la web manda dos órdenes por voz.
- **Rutas:** solo acepta `^/audio/[a-z0-9-]+-[a-f0-9]{8}\.m4a$` y la une al dominio de la app. Cualquier otra cosa da `no_disponible`.
- **Caché propio** de 80 MB en `cacheDir`, que borra lo menos usado. La primera vez necesita conexión; después, no.
- **Cierre:** al quitar la app de recientes, un sonido para dormir sigue y una rutina termina. Cerrar sesión para todo.
- **Descanso:** `RestTimerService` no cambia. En una rutina con música puede haber dos avisos: el del descanso y el de los controles.

## 2. Elección del motor en la web

- `getAudioEngine()` devuelve el nativo si el plugin está disponible y, si no, el web. Uno solo para dormir y entrenar: nunca suenan dos.
- Si el nativo falla al arrancar, lo dice; no cambia al web a media pista.
- `setupWorkoutMediaSession`, `updateWorkoutMediaSession` y `clearWorkoutMediaSession` conservan su firma y usan el plugin cuando existe. Las rutinas y la
  alberca no cambian su lógica.
- `canUseMediaKeys()` es verdadero en el navegador o con el plugin. Con el APK 1.11 todo queda como hoy.

## 3. Pantalla «Sonidos para dormir»

Ruta `/sonidos-dormir`, con la luz ámbar de «Buenas noches». Se llega desde Descubre, «Buenas noches» y Sueño.

```
Sonidos para dormir
[ Ruido rosa ] [ Ruido café ]
[ Olas  ▶    ] [ Lluvia     ]
Se apaga en:  15 min · 30 min · 1 h · 2 h · Toda la noche
Volumen  ────●────
        [ Pausar ]
Se apaga a las 23:45, bajando poco a poco.
```

- Tocar un sonido lo pone; tocar otro lo cambia sin reiniciar el temporizador. Tocar el que suena lo pausa.
- Empieza en 30 min y 50 %, y recuerda lo último elegido. «Toda la noche» se apaga a las 8 horas, y lo dice.
- Cambiar el tiempo a media noche cuenta desde ese momento. Durante la bajada, elegir más tiempo devuelve el volumen.
- Al volver a abrir la app muestra lo que está sonando. Hoy enseña una línea, «Sonando: Olas · se apaga a las 23:45», que lleva a la pantalla.
- Empezar una rutina, alberca o respiración para el sonido, como ya está definido.
- **Sin plugin:** la pantalla funciona y avisa: «En este dispositivo el sonido puede cortarse al bloquear la pantalla.» En Android añade que se arregla al
  actualizar la app.
- Sin conexión y sin la pista guardada: «Necesitas conexión la primera vez que uses este sonido.»
- Ningún texto promete dormir mejor ni trata el insomnio: es sonido de fondo.

## 4. Publicación

La app sigue en uso personal y círculo cerrado: el APK 1.12 se instala directo, sin Google Play.

1. La web primero: funciona igual con el APK 1.11.
2. Después, el APK 1.12 firmado con la llave de siempre (la de los APK 1.1 a 1.4 del archivo). Se instala encima, sin borrar datos, solo si la app instalada tiene
   esa misma firma; se comprueba antes. Si no coincide, **no se desinstala nada**: se perderían los datos sin sincronizar. Se decide con Luis.
3. Sin migraciones, sin permisos nuevos que aceptar y sin datos personales nuevos.

**Nota para una publicación futura en Google Play:** habrá que declarar en Play Console el uso del servicio en primer plano `mediaPlayback` (y revisar la
declaración de `health`, que ya se usa). No bloquea la instalación directa.

## Cómo se comprueba

- **JVM:** bajada para dormir, tope de 8 horas, validación de rutas y decisión de botones (a la web o al reproductor).
- **Web:** contrato del motor nativo con un plugin simulado, elección de motor, APK anterior, pantalla y línea de Hoy.
- **CI:** compila con R8 y corre las pruebas JVM, como hoy.
- **Teléfono de Luis, antes de publicar:**
  - Las cuatro preguntas del apartado 0, ya con la app completa.
  - 10 minutos sonando con la pantalla bloqueada, con la batería gastada anotada. Luis descartó la prueba de 8 horas por larga; el tope de 8 horas queda
    comprobado solo con pruebas JVM.
  - Desconectar los audífonos, al dormir y al entrenar. Pausar y comprobar que la CPU queda libre.
  - Pausar, seguir y saltar desde audífonos y pantalla bloqueada, con y sin música.
  - Una llamada, una alarma y otra app de música.
  - Quitar la app de recientes al dormir y al entrenar.
  - Repetición de cada pista sin corte audible.

### Resultados del APK 1.12 (29 de diciembre de 2026, Samsung SM-F731B, Android 17)

- Se instaló sobre la 1.9 con la misma firma. La sesión y los permisos se conservaron.
- **Fallo encontrado y corregido:** la app se cerraba al pausar un sonido con los botones del sistema (`Facade` se llamaba a sí misma sin fin).
- Tres sonidos tocados seguidos: suena solo el último.
- Pantalla bloqueada: 10 minutos sin corte, incluido el paso del final al principio de la pista. Pausa de 5 minutos con la CPU libre y el servicio en
  primer plano; se reanudó sin desbloquear. Se apagó solo a la hora elegida (30 minutos) y el servicio se cerró. Teléfono con cable: no se midió la batería.
- «Olas» suena sintético, según Luis. Se cambiará por una grabación real CC0, igual que «Lluvia».
- Rutina, con botones simulados por adb: con música, pausar detiene la cuenta y la música, seguir las reanuda, y siguiente y anterior cambian de paso. Con
  «Ninguna» y «Controlar con audífonos» se probaron pausar y seguir.
- Otra app con sonido (Chrome): la música se pausa con aviso y vuelve desde la pantalla o con el botón de sonar. Con «Ninguna», cambiar de paso no le quita
  el audio a la otra app.
- Quitar de recientes: la rutina termina; un sonido para dormir sigue, y Hoy lo muestra al volver.
- Sin concluir: el cierre a los 10 minutos en pausa. A los 5 minutos seguía activo, y el cable se desconectó antes de los 10.
- Falta: audífonos Bluetooth reales, una llamada, `chrome://crash` y recargar la página a media rutina.
