# Voz pregenerada con KittenTTS

## Intención

La voz del reproductor de rutinas usa `speechSynthesis` y suena robótica. Se cambia por audios pregenerados con KittenTTS 2, voz `SpanishTango` (elegida por oído).

**Objetivo:** voz natural, sin modelo dentro de la app y que funcione sin conexión.
**No objetivo:** generar voz en el teléfono, elegir entre varias voces, cambiar pitidos o vibración.

## Enfoques

| Enfoque | A favor | En contra |
|---|---|---|
| **Audios pregenerados (elegido)** | Poco peso, sin latencia, permite el modelo grande | Texto nuevo exige regenerar |
| KittenTTS Nano en la app | Lee cualquier texto | Sonó robótico, pide cambiar la CSP |
| Voz del sistema | Sin trabajo | Es lo que se quiere quitar |

## Diseño

**Clips** (unos 280, unos 3 MB, estimado), AAC `.m4a` convertidos con `afconvert`:

- `1`, `2`, `3`, «¡Vamos!», «Rutina terminada. Buen trabajo.», «Voz activada».
- «Empieza, N segundos» y «Descansa N segundos.», con N de 5 a 300 en pasos de 5.
- «Sigue {nombre}.» para los 157 ejercicios del catálogo.

**Generación:** `scripts/voz/` lee los nombres de las migraciones, genera los clips que falten en `public/voz/` y escribe un manifiesto de texto a archivo. Se corre a mano en la Mac; la app y CI no dependen de Python. La versión de `kittenml` queda fijada.

**Reproducción:** `speakEs` conserva su firma. Parte el texto en frases con clip y las encadena con el `AudioContext` que ya existe. Si falta cualquier parte (un N fuera de rango, un ejercicio nuevo), dice la frase completa con `speechSynthesis`, para no mezclar dos voces. `stopSpeech` detiene también los clips. En perfil alberca sube el volumen.

**Sin conexión:** `.m4a` entra en el precache del service worker.

**Atribución:** «Powered by KittenML» en Perfil, junto a la política de privacidad, más `public/voz/Notice.txt` y una copia de la licencia Stellon Labs Community.

## Pruebas

- El manifiesto cubre los 157 ejercicios y cada archivo listado existe.
- Con clip no se llama a `speechSynthesis`; sin clip, sí.
- `stopSpeech` y una frase nueva cortan el audio anterior.
- Las pruebas actuales de audio siguen pasando.

## Queda a criterio de quien implemente

Nombres de archivo, forma del manifiesto y ganancia en perfil alberca. Revisar de oído una muestra de clips cortos (`1`, `2`, `3`), que los modelos TTS suelen pronunciar mal.

## Supuesto por confirmar

Uso no comercial. Si la app se vende o cobra, hay que registrarse con Stellon Labs antes de publicar.
