import { useState } from 'preact/hooks';
import { navigateBack } from '../back';
import { getMascotName } from '../mascot-name';
import { todayLocal } from '../today';
import { IconBack } from '../components/Icons';
import { Mascot } from '../components/Mascot';
import { holdFreePattern } from '../../shared/breath/care';
import { BREATH_PATTERNS } from '../../shared/breath/patterns';
import { loadPrefs } from '../breath/presets';
import { RhythmDiagram } from '../breath/RhythmDiagram';
import { useBreathCare } from '../breath/use-care';
import { ensureResumed, getContext } from '../workout-audio';

const RITUAL_KEY = 'brazada.night_ritual';
/** La sesión común de Respiración: empieza sola y, según el perfil, cambia a un ritmo sin retención. */
const BREATH_HREF = '/respiracion?p=478&t=night&m=3&go=1';

const CHECK_ITEMS: readonly { id: string; label: string }[] = [
  { id: 'phone', label: 'Dejé el celular en silencio' },
  { id: 'lights', label: 'Bajé la luz del cuarto' },
  { id: 'mind', label: 'Solté pendientes para mañana' },
];

const MOOD_CHIPS = ['En calma', 'Cansancio rico', 'Mente inquieta'] as const;
type NightMood = (typeof MOOD_CHIPS)[number];

type SavedRitual = { date: string; checks: string[]; mood: NightMood | null; closed?: boolean };

function readRitual(date: string): SavedRitual | null {
  try {
    const raw = localStorage.getItem(RITUAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedRitual;
    return parsed && parsed.date === date ? parsed : null;
  } catch {
    return null;
  }
}

function saveRitual(entry: SavedRitual): void {
  try {
    localStorage.setItem(RITUAL_KEY, JSON.stringify(entry));
  } catch {
    /* sin almacenamiento */
  }
}

export function BuenasNoches() {
  const today = todayLocal();
  const initial = readRitual(today);
  const name = getMascotName();

  const care = useBreathCare();
  const pattern = care && BREATH_PATTERNS[care.holds === 'libre' ? '478' : holdFreePattern('478')];

  const [checks, setChecks] = useState<string[]>(initial?.checks ?? []);
  const [nightMood, setNightMood] = useState<NightMood | null>(initial?.mood ?? null);
  /** «Cerrar la noche» ya se tocó. Lo guardado por versiones anteriores siempre venía de ese botón. */
  const [closed, setClosed] = useState(!!initial && initial.closed !== false);
  const [savedNotice, setSavedNotice] = useState(closed ? 'Ritual guardado para esta noche.' : '');

  function toggleCheck(id: string) {
    setChecks((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  const persistRitual = (isClosed: boolean) => saveRitual({ date: today, checks, mood: nightMood, closed: isClosed });

  function handleSaveNight() {
    persistRitual(true);
    setClosed(true);
    setSavedNotice('Buenas noches. Que descanses con calma.');
  }

  /** El navegador solo deja arrancar el audio dentro de un toque: se prepara aquí para la sesión que sigue. */
  function handleBreathe() {
    persistRitual(closed);
    const { soundscape, voice } = loadPrefs();
    const ctx = soundscape === 'silencio' && voice === 'no' ? null : getContext();
    if (ctx) void ensureResumed(ctx);
  }

  return (
    <main class="screen-enter night-ritual">
      <header class="subbar night-subbar">
        <a
          class="back-btn"
          href="/"
          aria-label="Volver a Hoy"
          onClick={(e) => {
            e.preventDefault();
            navigateBack('/');
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Buenas noches</h1>
        </div>
      </header>

      <section class="night-card night-hero" aria-label={`Acompañamiento nocturno de ${name}`}>
        <Mascot mood="sleepy" size={88} name={name} />
        <p class="night-copy">
          Luz ámbar suave para bajar el ritmo antes de dormir. Sin pendientes ni pantallas brillantes.
        </p>
      </section>

      <section class="night-card night-breath" aria-label="Respirar antes de dormir">
        <h2>Respirar antes de dormir</h2>
        {pattern && (
          <>
            <p class="night-copy">{pattern.label} · 3 min</p>
            <RhythmDiagram phases={pattern.phases} compact />
          </>
        )}
        <a class="night-btn primary full" href={BREATH_HREF} onClick={handleBreathe}>
          Empezar
        </a>
      </section>

      <section class="night-card" aria-label="Sonidos para dormir">
        <h2>Sonidos para dormir</h2>
        <p class="night-copy">Ruido, olas o lluvia de fondo que se apagan solos.</p>
        <a class="night-btn full" href="/sonidos-dormir" onClick={() => persistRitual(closed)}>
          Elegir un sonido
        </a>
      </section>

      <section class="night-card" aria-label="Cierre tranquilo">
        <h2>Antes de apagar</h2>
        <ul class="night-checks" role="list">
          {CHECK_ITEMS.map((item) => {
            const on = checks.includes(item.id);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  class={`night-check-row${on ? ' on' : ''}`}
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => toggleCheck(item.id)}
                >
                  <span class="night-check-dot" aria-hidden="true">
                    {on ? '✓' : ''}
                  </span>
                  <span>{item.label}</span>
                </button>
              </li>
            );
          })}
        </ul>

        <div class="night-moods" role="group" aria-label="Cómo se siente tu noche">
          {MOOD_CHIPS.map((m) => (
            <button
              key={m}
              type="button"
              class={`night-chip${nightMood === m ? ' on' : ''}`}
              aria-pressed={nightMood === m}
              onClick={() => setNightMood(nightMood === m ? null : m)}
            >
              {m}
            </button>
          ))}
        </div>

        <button type="button" class="night-btn primary full" onClick={handleSaveNight}>
          Cerrar la noche
        </button>
        {savedNotice && (
          <p class="night-saved" role="status" aria-live="polite">
            {savedNotice}{' '}
            <a class="night-link" href="/">
              Volver a Hoy
            </a>
          </p>
        )}
      </section>
    </main>
  );
}
