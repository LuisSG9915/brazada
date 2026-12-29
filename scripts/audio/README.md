# Pistas de fondo

Genera los sonidos para dormir (ruido rosa, ruido café, olas, lluvia) y la música de las rutinas (Amanecer, Marea). No usa grabaciones de
terceros. Solo en Mac, por `afconvert`.

```bash
python3.12 -m venv .venv-audio
```

```bash
.venv-audio/bin/pip install numpy soundfile
```

Primero las muestras de 30 s, en `data/audio/muestras/` (fuera de git). Alguien tiene que oírlas antes de seguir:

```bash
.venv-audio/bin/python scripts/audio/generar.py --muestra
```

Con las aprobadas, las pistas de 10 minutos en `data/audio/`. Imprime las líneas para `AUDIO_TRACKS`, en `src/shared/audio-tracks.ts`:

```bash
.venv-audio/bin/python scripts/audio/generar.py olas lluvia
```

`--toma 2` da otra versión de la misma pista. Cada archivo se sube a R2 en `brazada-videos/audio/`, y debe estar ahí antes de publicar la app.
