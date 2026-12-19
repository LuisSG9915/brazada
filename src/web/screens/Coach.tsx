import { useState } from 'preact/hooks';
import { navigateBack } from '../back';
import { apiJson } from '../api';
import { IconBack } from '../components/Icons';
import { newId } from '../../shared/ids';
import { getMascotName } from '../mascot-name';

const SUGERENCIAS = [
  '¿Cómo voy esta semana?',
  '¿Por qué me siento cansado?',
  '¿Me conviene entrenar hoy?',
  '¿Cómo duermo mejor?',
  '¿Qué me conviene comer antes de entrenar?',
];

/**
 * Coach IA ("Preguntar a Tali"): la única pantalla que requiere red. Responde con datos
 * reales del usuario (sueño, entrenos, comida, recuperación); no es atención médica.
 */
export function Coach() {
  const name = getMascotName();
  const [question, setQuestion] = useState('');
  const [asked, setAsked] = useState('');
  const [answer, setAnswer] = useState('');
  const [crisis, setCrisis] = useState<'crisis' | 'alimentacion' | null>(null);
  const [phase, setPhase] = useState<'idle' | 'sending' | 'done'>('idle');
  const [error, setError] = useState('');

  async function ask(q: string) {
    const text = q.trim();
    if (text.length < 3 || phase === 'sending') return;
    setAsked(text);
    setPhase('sending');
    setError('');
    setAnswer('');
    setCrisis(null);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setError(`Preguntar a ${name} necesita señal. Todo lo demás de la app funciona sin conexión.`);
      setPhase('idle');
      return;
    }
    try {
      const r = await apiJson<{ answer?: string; error?: string; crisis?: 'crisis' | 'alimentacion' }>('/api/ai/coach', {
        method: 'POST',
        body: JSON.stringify({ question: text }),
        headers: { 'idempotency-key': newId() },
      });
      if (r.error === 'no_entendido') {
        setError('No pude armar una respuesta con tus datos. Vuelve a intentarlo.');
        setPhase('idle');
        return;
      }
      setAnswer(r.answer ?? '');
      setCrisis(r.crisis ?? null);
      setPhase('done');
    } catch (err) {
      const status = (err as { status?: number }).status;
      setError(
        status === 429
          ? 'Llegaste al límite de preguntas con IA de hoy. Se recuenta mañana.'
          : status === 403
            ? 'Para usar el Coach necesitamos tu permiso sobre tus datos de salud. Puedes darlo en /consentimiento.'
            : 'No hubo respuesta. Revisa tu conexión e inténtalo de nuevo.',
      );
      setPhase('idle');
    }
  }

  return (
    <main class="screen-enter">
      <header class="subbar">
        <a class="back-btn" href="/" aria-label="Volver" onClick={(e) => { e.preventDefault(); navigateBack('/'); }}>
          <IconBack size={20} />
        </a>
        <div class="subbar-title"><h1>Preguntar a {name}</h1></div>
      </header>

      <section class="card">
        <p class="muted">{name} responde con tus datos reales de sueño, entrenos, comida y recuperación. No es atención médica.</p>
        <form onSubmit={(e) => { e.preventDefault(); void ask(question); }}>
          <label for="coach-q">Tu pregunta</label>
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

      {phase === 'idle' && !answer && (
        <section class="card" aria-label="Preguntas sugeridas">
          <h2>Prueba con…</h2>
          <div class="chips">
            {SUGERENCIAS.map((s) => (
              <button key={s} type="button" class="chip" onClick={() => void ask(s)}>{s}</button>
            ))}
          </div>
        </section>
      )}

      {phase === 'sending' && (
        <p class="muted" role="status">Revisando tus datos…</p>
      )}

      {answer && (
        <section class="card coach-answer" aria-label={`Respuesta de ${name}`}>
          <h2>{name} responde</h2>
          <p class="muted coach-asked">Preguntaste: {asked}</p>
          <p>{answer}</p>
          {crisis && (
            <p class="item-row">
              <a class="btn primary" href="tel:8009112000">Llamar a la Línea de la Vida</a>
              {crisis === 'crisis' && <a class="btn" href="tel:911">Llamar al 911</a>}
            </p>
          )}
        </section>
      )}

      {error && <p class="error" role="alert">{error}</p>}
    </main>
  );
}
