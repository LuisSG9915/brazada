"""Genera los clips de voz del reproductor de rutinas. Ver README.md."""
import hashlib
import json
import sqlite3
import subprocess
import tempfile
import wave
from pathlib import Path

VOICE = "SpanishTango"
MODEL = "KittenML/kitten-tts-2"
ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "voz"
MANIFEST = ROOT / "src" / "web" / "voz-manifest.json"

# Voz de movimiento: las mismas palabras que CUE_WORDS en src/web/exercise-anim/cues.ts.
CUES = ("Bajamos.", "Subimos.", "Empujamos.", "Jalamos.", "Regresamos.", "Abrimos.", "Cerramos.", "Estiramos.",
        "Doblamos.", "Giramos.", "Cadera atrás.", "Paso.")
# Deben caber en la fase que nombran.
CUE_MAX_S = 1.15
# Voz de respiración: las mismas frases y límites (segundos) que src/shared/breath/voice.ts.
BREATH = {"Busca una postura cómoda.": 2.5, "Inhala.": 1.15, "Y más.": 0.8, "Sostén.": 1.15, "Exhala.": 1.15,
          "Vamos cerrando.": 1.5, "Listo. Respira normal.": 3}
# Voz motivadora: las mismas frases y límites (segundos) que src/shared/motivation.ts.
MOTIVATION = {
    "Qué bueno que estás aquí.": 3.5, "Vamos a empezar con calma.": 3.5, "Hoy también cuenta.": 3.5,
    "Este rato es para ti.": 3.5, "Vamos, a tu ritmo.": 3.5,
    "Vas bien.": 1.2, "Sigue así.": 1.2, "Con control.": 1.2, "Tú puedes.": 1.2, "Eso es.": 1.2, "Ánimo.": 1.2,
    "Buen trabajo.": 3.5, "Vas muy bien.": 3.5, "Una serie a la vez.": 3.5, "Respira y suelta los hombros.": 3.5,
    "Vas a tu ritmo.": 3.5, "Ya falta menos.": 3.5, "Toma aire con calma.": 3.5,
    "Lo lograste.": 3.5, "Qué buena sesión.": 3.5, "Gracias por darte este tiempo.": 3.5,
    "Bien hecho. Ahora, a descansar.": 3.5,
}
# Se recortan los silencios y se revisa su duración.
LIMITS = BREATH | MOTIVATION

UNITS = ("cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince "
         "dieciséis diecisiete dieciocho diecinueve veinte veintiuno veintidós veintitrés veinticuatro "
         "veinticinco veintiséis veintisiete veintiocho veintinueve").split()
TENS = {3: "treinta", 4: "cuarenta", 5: "cincuenta", 6: "sesenta", 7: "setenta", 8: "ochenta", 9: "noventa"}


def words(n: int) -> str:
    if n < 30:
        return UNITS[n]
    if n < 100:
        return TENS[n // 10] + (f" y {UNITS[n % 10]}" if n % 10 else "")
    if n == 100:
        return "cien"
    head = {1: "ciento", 2: "doscientos", 3: "trescientos"}[n // 100]
    return head + (f" {words(n % 100)}" if n % 100 else "")


def catalog_names() -> list[str]:
    db = sqlite3.connect(":memory:")
    for migration in sorted((ROOT / "migrations").glob("*.sql")):
        db.executescript(migration.read_text(encoding="utf-8"))
    return [r[0] for r in db.execute("SELECT name FROM exercises WHERE owner_user_id IS NULL")]


def phrases() -> dict[str, str]:
    """Clave que recibe speakEs (o media frase) -> texto que se sintetiza."""
    out = {"1": "Uno.", "2": "Dos.", "3": "Tres.", "¡Vamos!": "¡Vamos!",
           "Rutina terminada. Buen trabajo.": "Rutina terminada. Buen trabajo.",
           "Voz activada": "Voz activada."}
    # Conteo de repeticiones: el reproductor lo dice con voz solo si están todos los números.
    out |= {str(n): f"{words(n).capitalize()}." for n in range(4, 31)}
    out |= {"Dos más.": "¡Dos más!", "Cambia de lado.": "Cambia de lado."}
    out |= {w: w for w in (*CUES, *LIMITS)}
    for n in range(5, 301, 5):
        out[f"Empieza, {n} segundos"] = f"Empieza, {words(n)} segundos."
        out[f"Descansa {n} segundos."] = f"Descansa {words(n)} segundos."
    for name in catalog_names():
        out[f"Sigue {name}."] = f"Sigue {name}."
    return out


def filename(text: str) -> str:
    return hashlib.sha1(f"{VOICE}|{text}".encode()).hexdigest()[:12] + ".m4a"


def trim(audio, rate: int):
    """Quita el silencio de los extremos: una palabra de movimiento tiene que sonar justo al empezar la fase."""
    import numpy as np

    audio = np.asarray(audio).squeeze()
    loud = np.flatnonzero(np.abs(audio) > 0.02 * np.abs(audio).max())
    pad = int(0.03 * rate)
    return audio[max(0, loud[0] - pad):loud[-1] + pad]


def seconds(path: Path) -> float:
    info = subprocess.run(["afinfo", str(path)], capture_output=True, text=True, check=True).stdout
    return float(info.split("estimated duration:")[1].split()[0])


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = {key: filename(text) for key, text in phrases().items()}
    pending = {manifest[key]: text for key, text in phrases().items() if not (OUT / manifest[key]).exists()}
    if pending:
        import soundfile as sf
        from kittenml import KittenTTS

        model = KittenTTS(MODEL, backend="mlx")
        with tempfile.TemporaryDirectory() as tmp:
            for i, (file, text) in enumerate(pending.items(), 1):
                wav = Path(tmp) / "clip.wav"
                audio = model.generate(text, voice=VOICE)
                sf.write(wav, trim(audio, model.sample_rate) if text in CUES or text in LIMITS else audio, model.sample_rate)
                part = Path(tmp) / file
                subprocess.run(["afconvert", "-f", "m4af", "-d", "aac", "-b", "32000", str(wav), str(part)], check=True)
                part.replace(OUT / file) if part.stat().st_dev == OUT.stat().st_dev else (OUT / file).write_bytes(part.read_bytes())
                print(f"{i}/{len(pending)} {text}", flush=True)
    for old in OUT.glob("*.m4a"):
        if old.name not in manifest.values():
            old.unlink()
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    for key, file in sorted(manifest.items()):
        length = seconds(OUT / file)
        if not 0.3 <= length <= (CUE_MAX_S if key in CUES else LIMITS.get(key, 8)):
            print(f"REVISAR {length:.2f}s {file} {key}")


if __name__ == "__main__":
    main()
