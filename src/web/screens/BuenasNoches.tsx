import { useEffect, useState } from 'preact/hooks';
import { navigateBack } from '../back';
import { getMascotName } from '../mascot-name';
import { todayLocal } from '../today';
import { IconBack } from '../components/Icons';
import { Mascot } from '../components/Mascot';

const RITUAL_KEY = 'brazada.night_ritual';
const TOTAL_CYCLES = 4;

type PhaseKey = 'inhale' | 'hold' | 'exhale';
const PHASES: readonly { key: PhaseKey; label: string; seconds: number }[] = [
  { key: 'inhale', label: 'Inhala suave', seconds: 4 },
  { key: 'hold', label: 'Sostén con calma', seconds: 7 },
  { key: 'exhale', label: 'Exhala largo', seconds: 8 },
];

const CHECK_ITEMS: readonly { id: string; label: string }[] = [
  { id: 'phone', label: 'Dejé el celular en silencio' },
  { id: 'lights', label: 'Bajé la luz del cuarto' },
  { id: 'mind', label: 'Solté pendientes para mañana' },
];

const MOOD_CHIPS = ['En calma', 'Cansancio rico', 'Mente inquieta'] as const;
type NightMood = (typeof MOOD_CHIPS)[number];

type SavedRitual = { date: string; checks: string[]; mood: NightMood | null; cyclesDone: number };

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

  const [timer, setTimer] = useState(() => ({
    running: false,
    cycle: 1,
    phaseIdx: 0,
    secLeft: PHASES[0].seconds,
    doneCycles: initial?.cyclesDone ?? 0,
    completed: (initial?.cyclesDone ?? 0) >= TOTAL_CYCLES,
  }));

  const [checks, setChecks] = useState<string[]>(initial?.checks ?? []);
  const [nightMood, setNightMood] = useState<NightMood | null>(initial?.mood ?? null);
  const [savedNotice, setSavedNotice] = useState(initial ? 'Ritual guardado para esta noche.' : '');

  const { running, cycle, phaseIdx, secLeft, doneCycles, completed } = timer;
  const phase = PHASES[phaseIdx];

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setTimer((s) => {
        if (!s.running) return s;
        if (s.secLeft > 1) return { ...s, secLeft: s.secLeft - 1 };
        if (s.phaseIdx < PHASES.length - 1) {
          const nextIdx = s.phaseIdx + 1;
          return { ...s, phaseIdx: nextIdx, secLeft: PHASES[nextIdx].seconds };
        }
        if (s.cycle < TOTAL_CYCLES) {
          return {
            ...s,
            cycle: s.cycle + 1,
            doneCycles: Math.max(s.doneCycles, s.cycle),
            phaseIdx: 0,
            secLeft: PHASES[0].seconds,
          };
        }
        return { ...s, doneCycles: TOTAL_CYCLES, completed: true, running: false, secLeft: 0 };
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running]);

  function startOrToggle() {
    setTimer((s) => {
      if (s.completed) {
        return { ...s, running: true, cycle: 1, phaseIdx: 0, secLeft: PHASES[0].seconds, completed: false };
      }
      return { ...s, running: !s.running };
    });
  }

  function resetBreath() {
    setTimer((s) => ({ ...s, running: false, cycle: 1, phaseIdx: 0, secLeft: PHASES[0].seconds, completed: false }));
  }

  function toggleCheck(id: string) {
    setChecks((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  function handleSaveNight() {
    saveRitual({
      date: today,
      checks,
      mood: nightMood,
      cyclesDone: Math.max(doneCycles, completed ? TOTAL_CYCLES : 0),
    });
    setSavedNotice('Buenas noches. Que descanses con calma.');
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
        <a class="link night-link" href="/respiracion?p=478">
          Respirar
        </a>
      </header>

      <section class="night-card night-hero" aria-label={`Acompañamiento nocturno de ${name}`}>
        <Mascot mood="sleepy" size={88} name={name} />
        <p class="night-copy">
          Luz ámbar suave para bajar el ritmo antes de dormir. Sin pendientes ni pantallas brillantes.
        </p>
      </section>

      <section class="night-card night-breath" aria-label="Respiración 4-7-8">
        <div class="section-head">
          <h2>Respiración 4-7-8</h2>
          <span class="night-pill num">{completed ? '4 de 4' : `Ciclo ${cycle} de ${TOTAL_CYCLES}`}</span>
        </div>

        <div class="night-orb-wrap" data-phase={completed ? 'done' : running ? phase.key : 'idle'}>
          <div class="night-orb" aria-hidden="true">
            <span class="night-sec num">{completed ? '✓' : secLeft}</span>
          </div>
          <p class="night-phase-label" aria-live="polite">
            {completed
              ? '4 ciclos completos. Tu cuerpo ya puede soltar el día.'
              : running
                ? `${phase.label} · ${secLeft} s`
                : '76 s en total · 4 ciclos tranquilos'}
          </p>
        </div>

        <div class="night-actions">
          <button type="button" class="night-btn primary" aria-pressed={running} onClick={startOrToggle}>
            {completed
              ? 'Repetir 4 ciclos'
              : running
                ? 'Pausar'
                : cycle > 1 || secLeft !== PHASES[0].seconds
                  ? 'Reanudar'
                  : 'Empezar 4-7-8'}
          </button>
          <button type="button" class="night-btn" onClick={resetBreath}>
            Reiniciar
          </button>
        </div>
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
