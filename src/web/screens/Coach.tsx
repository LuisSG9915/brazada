import { aiBlockedMessage } from '../ai-blocked';
import { useEffect, useRef, useState } from 'preact/hooks';
import { navigateBack } from '../back';
import { apiJson } from '../api';
import { IconBack } from '../components/Icons';
import { CRISIS_RESOURCES_LINE } from '../../shared/crisis';
import { newId } from '../../shared/ids';
import { getMascotName } from '../mascot-name';
import { recordAiFeedback } from '../ai-feedback';

type Crisis = 'crisis' | 'alimentacion' | null;
/** Un turno del hilo. Vive solo en memoria: preguntas y respuestas de salud no se guardan en el dispositivo. */
interface Turn {
  id: string;
  q: string;
  a: string;
  crisis: Crisis;
  rating: boolean | null;
}
const MAX_TURNS = 8;

const SUGERENCIAS = [
  '¿Cómo voy esta semana?',
  '¿Por qué me siento cansado?',
  '¿Me conviene entrenar hoy?',
  '¿Cómo duermo mejor?',
  '¿Qué me conviene comer antes de entrenar?',
];

export type CoachAction = { href: string; label: string; hint: string };

const foldText = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Propone hasta 2 accesos útiles a partir del tema de la pregunta y la respuesta. */
export function coachActionsFor(question: string, answer: string): CoachAction[] {
  const hay = foldText(`${question} ${answer}`);
  const found: CoachAction[] = [];
  const push = (action: CoachAction) => {
    if (!found.some((x) => x.href === action.href) && found.length < 2) found.push(action);
  };

  if (/sueno|dorm|noche|cansad|fatig/.test(hay)) {
    push({ href: '/buenas-noches', label: 'Ritual de buenas noches', hint: 'Respiración guiada en luz ámbar' });
    push({ href: '/sueno', label: 'Ver tu sueño', hint: 'Fases y horas recientes' });
  }
  if (/respir|estres|ansie|calm|descans/.test(hay)) {
    push({ href: '/respiracion', label: 'Respirar con calma', hint: 'Una pausa guiada de minutos' });
  }
  if (/muscul|espalda|pierna|hombro|pecho|brazo|gluteo|core/.test(hay)) {
    push({ href: '/progreso/musculatura', label: 'Tu musculatura', hint: 'Mapa por día, semana y mes' });
  }
  if (/entren|rutina|alberca|nadar|pesas|ejercicio|cardio/.test(hay)) {
    push({ href: '/entreno/sugerido', label: 'Ir a Ejercicio', hint: 'Opciones listas para hoy' });
  }
  if (/com|proteina|cena|desayun|kcal|caloria|cerrar/.test(hay)) {
    push({ href: '/cerrar-dia', label: 'Cierra tu día', hint: 'Ideas sencillas para tu cena' });
  }
  if (/semana|progres|avance|peso|historial/.test(hay)) {
    push({ href: '/progreso', label: 'Ver tu progreso', hint: 'Resumen y constancia' });
  }
  return found;
}

/**
 * Coach IA ("Preguntar a Tali"): la única pantalla que requiere red. Responde con datos
 * reales del usuario (sueño, entrenos, comida, recuperación); no es atención médica.
 */
export function Coach() {
  const name = getMascotName();
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const lastRef = useRef<HTMLElement | null>(null);
  const [phase, setPhase] = useState<'idle' | 'sending' | 'done'>('idle');
  const [error, setError] = useState('');

  async function ask(q: string) {
    const text = q.trim();
    if (text.length < 3 || phase === 'sending') return;
    setPhase('sending');
    setError('');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setError(`Preguntar a ${name} necesita señal. Todo lo demás de la app funciona sin conexión.`);
      setPhase('idle');
      return;
    }
    try {
      const r = await apiJson<{ answer?: string; error?: string; crisis?: 'crisis' | 'alimentacion' }>(
        '/api/ai/coach',
        {
          method: 'POST',
          body: JSON.stringify({
            question: text,
            // Contexto del hilo: solo los 3 últimos turnos que no son de crisis, con la respuesta recortada.
            history: turns
              .filter((t) => !t.crisis)
              .slice(-3)
              .map((t) => ({ q: t.q, a: t.a.slice(0, 1500) })),
          }),
          headers: { 'idempotency-key': newId() },
        },
      );
      if (r.error === 'no_entendido') {
        setError('No pude armar una respuesta con tus datos. Vuelve a intentarlo.');
        setPhase('idle');
        return;
      }
      setTurns((t) =>
        [...t, { id: newId(), q: text, a: r.answer ?? '', crisis: r.crisis ?? null, rating: null }].slice(-MAX_TURNS),
      );
      setQuestion('');
      setPhase('done');
    } catch (err) {
      const status = (err as { status?: number }).status;
      setError(
        status === 429
          ? 'Llegaste al límite de preguntas con IA de hoy. Se recuenta mañana.'
          : (aiBlockedMessage(err) ?? 'No hubo respuesta. Revisa tu conexión e inténtalo de nuevo.'),
      );
      setPhase('idle');
    }
  }

  function rate(id: string, ok: boolean) {
    setTurns((t) => t.map((x) => (x.id === id ? { ...x, rating: ok } : x)));
    recordAiFeedback(id, ok);
  }

  // La respuesta nueva queda a la vista; el foco no se mueve (lo anuncia aria-live).
  useEffect(() => {
    lastRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [turns.length]);

  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          class="back-btn"
          href="/"
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            navigateBack('/');
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Preguntar a {name}</h1>
        </div>
      </header>

      <section class="card">
        <p class="muted">
          {name} responde con tus datos reales de sueño, entrenos, comida y recuperación. No es atención médica.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask(question);
          }}
        >
          <label for="coach-q">{turns.length ? 'Tu siguiente pregunta' : 'Tu pregunta'}</label>
          <textarea
            id="coach-q"
            rows={3}
            maxLength={500}
            value={question}
            placeholder="Ej. ¿Cómo voy esta semana con el sueño y la carga?"
            onInput={(e) => setQuestion((e.target as HTMLTextAreaElement).value)}
          />
          <button type="submit" class="btn primary full" disabled={phase === 'sending' || question.trim().length < 3}>
            {phase === 'sending' ? 'Preguntando…' : 'Preguntar'}
          </button>
        </form>
      </section>

      {phase === 'idle' && turns.length === 0 && (
        <section class="card" aria-label="Preguntas sugeridas">
          <h2>Prueba con…</h2>
          <div class="chips">
            {SUGERENCIAS.map((s) => (
              <button key={s} type="button" class="chip" onClick={() => void ask(s)}>
                {s}
              </button>
            ))}
          </div>
        </section>
      )}

      {phase === 'sending' && (
        <p class="muted" role="status">
          Revisando tus datos…
        </p>
      )}

      <div aria-live="polite">
        {turns.map((t, i) => (
          <section
            key={t.id}
            class="card coach-answer"
            aria-label={`Respuesta de ${name}`}
            ref={
              i === turns.length - 1
                ? (el) => {
                    lastRef.current = el;
                  }
                : undefined
            }
          >
            <h2>{name} responde</h2>
            <p class="muted coach-asked">Preguntaste: {t.q}</p>
            <p>{t.a}</p>
            {t.crisis && (
              <p class="item-row">
                <a class="btn primary" href="tel:8009112000">
                  Llamar a la Línea de la Vida
                </a>
                {t.crisis === 'crisis' && (
                  <a class="btn" href="tel:911">
                    Llamar al 911
                  </a>
                )}
              </p>
            )}
            {!t.crisis &&
              (() => {
                const actions = coachActionsFor(t.q, t.a);
                return actions.length > 0 ? (
                  <div class="coach-actions" role="group" aria-label="Acciones sugeridas">
                    {actions.map((act) => (
                      <a key={act.href} class="coach-action-card" href={act.href}>
                        <strong>{act.label}</strong>
                        <span class="muted">{act.hint}</span>
                      </a>
                    ))}
                  </div>
                ) : null;
              })()}
            {!t.crisis && (
              <div class="ai-check" role="group" aria-label="¿Te sirvió esta respuesta?">
                <span>¿Te sirvió?</span>
                <button
                  type="button"
                  class={t.rating === true ? 'btn on' : 'btn'}
                  aria-pressed={t.rating === true}
                  aria-label="Sí me sirvió"
                  onClick={() => rate(t.id, true)}
                >
                  👍
                </button>
                <button
                  type="button"
                  class={t.rating === false ? 'btn on' : 'btn'}
                  aria-pressed={t.rating === false}
                  aria-label="No me sirvió"
                  onClick={() => rate(t.id, false)}
                >
                  👎
                </button>
                {t.rating === false && <span class="muted">Gracias. Prueba preguntarlo con otras palabras.</span>}
              </div>
            )}
          </section>
        ))}
      </div>

      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      {/* Fija: también se ve si la IA está en pausa, sin cuota o sin red. */}
      <p class="muted">{CRISIS_RESOURCES_LINE}</p>
    </main>
  );
}
