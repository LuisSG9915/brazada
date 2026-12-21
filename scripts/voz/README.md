# Voz pregenerada

Genera `public/voz/*.m4a` y `src/web/voz-manifest.json`. Solo en Mac con Apple silicon (MLX y `afconvert`).
Correrlo al añadir ejercicios al catálogo o al cambiar una frase.

```bash
python3.12 -m venv .venv-voz
```

```bash
.venv-voz/bin/pip install "kittenml[mlx]==0.9.9" soundfile
```

```bash
.venv-voz/bin/python scripts/voz/generar.py
```

Para repetir un clip que suene mal, borrar su `.m4a` y volver a correr.
