"""Genera las pistas de fondo, sin grabaciones de terceros. Ver README.md.

Todo se arma sobre un círculo: lo que se sale por el final entra por el principio, así la pista se repite sin corte.
"""
import argparse
import hashlib
import subprocess
import tempfile
import zlib
from pathlib import Path

import numpy as np
import soundfile as sf

RATE = 44100
ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "audio"
RMS = 10 ** (-21 / 20)
# El AAC sube un poco los picos: con este margen ninguno llega a saturar.
PEAK = 10 ** (-6 / 20)


def noise(n: int, rng, gain) -> np.ndarray:
    """Ruido circular con la forma de `gain(frecuencia)`."""
    f = np.fft.rfftfreq(n, 1 / RATE)
    spectrum = gain(np.maximum(f, 1)) * np.exp(2j * np.pi * rng.random(f.size))
    spectrum[0] = 0
    x = np.fft.irfft(spectrum, n)
    return x / x.std()


def band(lo: float, hi: float, slope: float = 0.0):
    """Banda suave entre `lo` y `hi`; `slope` inclina el espectro (−0.5 rosa, −1 café)."""
    return lambda f: f**slope / np.sqrt(1 + (lo / f) ** 4) / np.sqrt(1 + (f / hi) ** 4)


def stereo(n: int, rng, gain, width: float) -> np.ndarray:
    mid, side = noise(n, rng, gain), noise(n, rng, gain)
    return np.stack([mid + width * side, mid - width * side], 1) / np.sqrt(1 + width**2)


def add(out: np.ndarray, at: int, piece: np.ndarray) -> None:
    """Suma `piece` desde `at`; lo que pasa del final sigue en el principio."""
    n = len(out)
    at %= n
    while len(piece):
        part = piece[: n - at]
        out[at : at + len(part)] += part
        piece, at = piece[len(part) :], 0


def drift(n: int, rng, period_s: float, depth: float) -> np.ndarray:
    """Variación lenta alrededor de 1."""
    count = max(3, round(n / RATE / period_s))
    knots = 1 + depth * rng.uniform(-1, 1, count)
    pos = np.arange(n) * count / n
    i = pos.astype(int)
    t = (1 - np.cos(np.pi * (pos - i))) / 2
    return knots[i % count] * (1 - t) + knots[(i + 1) % count] * t


def pan(x: np.ndarray, where) -> np.ndarray:
    """`where` de −1 (izquierda) a 1 (derecha)."""
    a = (np.asarray(where) + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)], 1)


def pieces(total: int, lo_s: float, hi_s: float, rng) -> list[int]:
    """Reparte el círculo en tramos de duración irregular que lo llenan justo."""
    count = max(2, round(total / RATE / ((lo_s + hi_s) / 2)))
    lengths = rng.uniform(lo_s, hi_s, count)
    edges = np.round(np.concatenate([[0], np.cumsum(lengths)]) * total / lengths.sum()).astype(int)
    return list(np.diff(edges))


def ruido_rosa(n, rng):
    return stereo(n, rng, band(30, 12000, -0.5), 0.5)


def ruido_cafe(n, rng):
    return stereo(n, rng, band(35, 6000, -1.0), 0.4)


def olas(n, rng):
    """Cada ola llega, rompe y se deshace en espuma; ninguna dura ni suena igual."""
    rumble = noise(n, rng, band(50, 260, -0.5))
    body = noise(n, rng, band(180, 1300, -0.5))
    crash = noise(n, rng, band(500, 4200, -0.4))
    foam = noise(n, rng, band(2500, 9500, -0.2))
    # La espuma burbujea: su volumen cambia muchas veces por segundo.
    fizz = np.clip(1 + 0.55 * noise(n, rng, band(6, 45)), 0.05, None)
    foam = foam * fizz

    # Mar de fondo, lejano.
    out = 0.16 * stereo(n, rng, band(60, 700, -0.8), 0.8) * drift(n, rng, 6, 0.45)[:, None]
    at = 0
    for length in pieces(n, 7, 13, rng):
        size = rng.uniform(0.55, 1.0)
        rise = length / RATE * rng.uniform(0.32, 0.45)
        tail = rng.uniform(8.0, 11.0)
        t = np.arange(int((rise + tail + 1) * RATE)) / RATE
        after = np.maximum(t - rise, 0)
        up = np.clip(t / rise, 0, 1)
        close = np.clip((t[-1] - t) / 4.0, 0, 1)
        # Rompe poco a poco, y la espuma llega un momento después: de golpe despertaría.
        hit, late = rng.uniform(1.1, 2.0), rng.uniform(0.3, 0.8)
        breaking = np.sin(np.clip((t - rise + hit) / hit, 0, 1) * np.pi / 2) ** 3
        foaming = np.sin(np.clip((t - rise + hit - late) / hit, 0, 1) * np.pi / 2) ** 3
        env = {
            "rumble": 0.75 * up**1.6 * np.exp(-after / 1.5),
            "body": 0.8 * up**2.6 * np.exp(-after / rng.uniform(1.0, 1.6)),
            "crash": 0.6 * breaking * np.exp(-after / rng.uniform(0.7, 1.2)),
            "foam": 0.3 * foaming * np.exp(-np.maximum(after - late, 0) / rng.uniform(1.8, 2.8)) + 0.03 * up**2 * np.exp(-after / 2),
        }
        start = at % n
        idx = (start + np.arange(len(t))) % n
        # Otro trozo de ruido en cada ola: así no se reconoce ninguna.
        roll = int(rng.integers(n))
        src = (idx + roll) % n
        wave = sum(env[k] * s[src] for k, s in (("rumble", rumble), ("body", body), ("crash", crash), ("foam", foam)))
        # La rompiente corre de un lado a otro.
        side = rng.uniform(-0.55, 0.55)
        add(out, start, pan(wave * size * close, np.linspace(side, side * -0.4, len(t))))
        at += length
    return out


def lluvia(n, rng):
    """Gotas sueltas de tamaño y lugar distintos sobre un fondo suave."""
    seconds = n / RATE
    out = 0.045 * stereo(n, rng, band(250, 3000, -0.8), 0.9)
    out *= drift(n, rng, 9, 0.35)[:, None]

    def tick():
        """Gota chica: un golpe muy breve."""
        length = int(rng.uniform(0.003, 0.014) * RATE)
        t = np.arange(length) / RATE
        tone = np.sin(2 * np.pi * rng.uniform(1400, 7500) * t + rng.uniform(0, 6.28))
        x = (0.55 * tone + 0.45 * rng.standard_normal(length)) * np.exp(-t / rng.uniform(0.0008, 0.003))
        x[:8] *= np.linspace(0, 1, 8)
        return x

    def plop():
        """Gota grande sobre agua: baja un poco y sube al cerrarse la burbuja."""
        length = int(rng.uniform(0.04, 0.09) * RATE)
        t = np.arange(length) / RATE
        f0 = rng.uniform(420, 1300)
        phase = 2 * np.pi * (f0 * t + f0 * rng.uniform(2, 6) * t**2)
        x = np.sin(phase) * np.exp(-t / rng.uniform(0.010, 0.022))
        x[:30] *= np.linspace(0, 1, 30)
        return x

    ticks, plops = [tick() for _ in range(500)], [plop() for _ in range(160)]
    # La lluvia arrecia y afloja: hay más gotas donde la densidad es mayor.
    density = drift(n, rng, 8, 0.5)
    for bank, per_second, level, spread in ((ticks, 230, 0.5, 0.95), (plops, 11, 0.42, 0.6)):
        for _ in range(int(per_second * seconds)):
            at = int(rng.integers(n))
            if rng.random() * 1.5 > density[at]:
                continue
            loud = level * np.exp(rng.normal(-0.6, spread))
            add(out, at, pan(bank[rng.integers(len(bank))] * min(loud, 0.9), rng.uniform(-0.9, 0.9)))
    return out


def reverb(x: np.ndarray, rng, seconds: float, wet: float) -> np.ndarray:
    """Sala grande, también circular."""
    n = len(x)
    length = min(n, int(seconds * RATE))
    t = np.arange(length) / RATE
    out = np.empty_like(x)
    for c in range(2):
        room = np.zeros(n)
        room[:length] = rng.standard_normal(length) * np.exp(-t * 6.9 / seconds)
        shape = band(120, 3200)(np.maximum(np.fft.rfftfreq(n, 1 / RATE), 1))
        spectrum = np.fft.rfft(room) * shape
        room = np.fft.irfft(spectrum, n)
        room /= np.sqrt((room**2).sum())
        out[:, c] = (1 - wet) * x[:, c] + wet * np.fft.irfft(np.fft.rfft(x[:, c]) * np.fft.rfft(room), n)
    return out


def hz(midi: float) -> float:
    return 440 * 2 ** ((midi - 69) / 12)


def pad(midi: float, seconds: float, attack: float, release: float, rng, bright: float) -> np.ndarray:
    """Nota larga y redonda: pocas armónicas, dos voces apenas desafinadas."""
    t = np.arange(int(seconds * RATE)) / RATE
    env = np.sin(np.clip(t / attack, 0, 1) * np.pi / 2) ** 2 * np.sin(np.clip((seconds - t) / release, 0, 1) * np.pi / 2) ** 2
    out = np.zeros((len(t), 2))
    for side, cents in ((-0.6, -4), (0.6, 4)):
        f = hz(midi + cents / 100)
        wobble = 0.0015 * np.sin(2 * np.pi * rng.uniform(0.08, 0.2) * t + rng.uniform(0, 6.28))
        x = sum(
            bright ** (k - 1) / k * np.sin(2 * np.pi * f * k * t + k * wobble * f + rng.uniform(0, 6.28))
            for k in range(1, 6)
        )
        out += pan(x * env, side)
    return out


def bell(midi: float, rng) -> np.ndarray:
    """Nota suelta, de ataque blando."""
    t = np.arange(int(4.5 * RATE)) / RATE
    f = hz(midi)
    x = np.sin(2 * np.pi * f * t) * np.exp(-t / 1.3) + 0.22 * np.sin(2 * np.pi * 2.0 * f * t) * np.exp(-t / 0.7)
    return pan(x * np.clip(t / 0.06, 0, 1) * np.clip((4.5 - t) / 0.5, 0, 1), rng.uniform(-0.6, 0.6))


def ambient(n, rng, chords, chord_s, notes, every_s, bright, room):
    out = np.zeros((n, 2))
    count = max(len(chords), round(n / RATE / chord_s / len(chords)) * len(chords))
    step = n / RATE / count
    for i in range(count):
        for midi in chords[i % len(chords)]:
            attack = max(4.0, step * 0.4)
            level = 0.16 if midi < 50 else 0.11
            start = int((i * step + rng.uniform(0, 0.6)) * RATE)
            add(out, start, level * pad(midi, step + attack + 1, attack, attack + 1, rng, bright))
    last = None
    at = rng.uniform(2, every_s)
    while at < n / RATE:
        chord = chords[int(at / step) % len(chords)]
        # Solo notas del acorde que suena, una o dos octavas arriba; nunca dos iguales seguidas.
        options = [m for m in notes if m % 12 in {c % 12 for c in chord} and m != last]
        last = int(rng.choice(options))
        add(out, int(at * RATE), rng.uniform(0.05, 0.1) * bell(last, rng))
        at += rng.uniform(0.6, 1.5) * every_s
    return reverb(out, rng, room, 0.45)


def amanecer(n, rng):
    """Re mayor, luminosa, con notas sueltas."""
    chords = [(38, 57, 62, 66, 69), (43, 59, 62, 66, 71), (35, 57, 62, 66, 73), (45, 57, 64, 69, 71)]
    return ambient(n, rng, chords, 7.5, range(69, 87), 2.6, 0.42, 4.0)


def marea(n, rng):
    """La menor, más grave y lenta, con un vaivén de mar muy lejano."""
    chords = [(33, 52, 57, 60, 64), (41, 53, 57, 60, 64), (36, 52, 55, 60, 67), (40, 52, 55, 59, 64)]
    x = ambient(n, rng, chords, 7.5, range(64, 80), 4.5, 0.3, 5.0)
    x /= x.std()
    sea = stereo(n, rng, band(120, 900, -0.8), 0.8) * (drift(n, rng, 5, 0.8) ** 2)[:, None]
    return x + 0.12 * sea


TRACKS = {
    "ruido-rosa": ("Ruido rosa", "sleep", ruido_rosa),
    "ruido-cafe": ("Ruido café", "sleep", ruido_cafe),
    "olas": ("Olas", "sleep", olas),
    "lluvia": ("Lluvia", "sleep", lluvia),
    "amanecer": ("Amanecer", "workout", amanecer),
    "marea": ("Marea", "workout", marea),
}


def master(x: np.ndarray) -> np.ndarray:
    """Mismo volumen en todas; los picos se redondean."""
    x = x - x.mean(0)
    return PEAK * np.tanh(x * RMS / x.std() / PEAK)


def render(name: str, seconds: float, take: int) -> np.ndarray:
    # Semilla fija por pista: el mismo script da el mismo archivo.
    rng = np.random.default_rng([zlib.crc32(name.encode()), take])
    return master(TRACKS[name][2](int(seconds * RATE), rng))


def encode(x: np.ndarray, target: Path) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / "pista.wav"
        sf.write(wav, x, RATE, subtype="PCM_16")
        subprocess.run(["afconvert", "-f", "m4af", "-d", "aac", "-b", "96000", str(wav), str(target)], check=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pistas", nargs="*", help="por defecto, todas")
    parser.add_argument("--muestra", action="store_true", help="30 s de cada una en data/audio/muestras/")
    parser.add_argument("--toma", type=int, default=1, help="otra versión de la misma pista")
    args = parser.parse_args()
    unknown = set(args.pistas) - set(TRACKS)
    if unknown:
        parser.error(f"no existe: {', '.join(sorted(unknown))}")
    folder = OUT / "muestras" if args.muestra else OUT
    folder.mkdir(parents=True, exist_ok=True)
    seconds = 30 if args.muestra else 600
    for i, (name, (title, kind, _)) in enumerate(TRACKS.items(), 1):
        if args.pistas and name not in args.pistas:
            continue
        part = folder / f"{name}.parcial.m4a"
        encode(render(name, seconds, args.toma), part)
        if args.muestra:
            part.replace(folder / f"{i}-{name}.m4a")
            print(f"{i}-{name}.m4a")
            continue
        file = f"{name}-{hashlib.sha256(part.read_bytes()).hexdigest()[:8]}.m4a"
        part.replace(folder / file)
        print(f"  {{ id: '{name}', title: '{title}', kind: '{kind}', url: '/audio/{file}', durationS: {seconds} }},")


if __name__ == "__main__":
    main()
