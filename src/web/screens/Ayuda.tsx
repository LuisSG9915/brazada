import { useState } from 'preact/hooks';
import { apiFetch } from '../api';
import { navigateBack } from '../back';
import { IconBack } from '../components/Icons';
import { CONTACTO } from '../../shared/contact';
import { CRISIS_RESOURCES_LINE, isCrisisQuestion } from '../../shared/crisis';
import { FEEDBACK_KINDS, FEEDBACK_LABEL, FEEDBACK_MAX, type FeedbackKind } from '../../shared/feedback';
import { newId } from '../../shared/ids';

/** Pantalla donde falló algo (`?desde=/progreso`), si se llegó desde un error. */
const fromRoute = () => new URLSearchParams(location.search).get('desde')?.slice(0, 200) || undefined;

/** Respuestas rápidas y un mensaje al equipo. */
export function Ayuda() {
  const [kind, setKind] = useState<FeedbackKind>('problema');
  const [message, setMessage] = useState('');
  const [id, setId] = useState(newId);
  const [state, setState] = useState<'edit' | 'sending' | 'sent'>('edit');
  const [error, setError] = useState('');

  const send = async () => {
    if (state === 'sending') return;
    const text = message.trim();
    if (!text) {
      setError('Escribe tu mensaje antes de enviarlo.');
      return;
    }
    setError('');
    setState('sending');
    const res = await apiFetch('/api/feedback', {
      method: 'POST',
      body: JSON.stringify({ id, kind, message: text, route: fromRoute() }),
    }).catch(() => null);
    if (res?.ok) {
      setState('sent');
      setMessage('');
      setId(newId());
      return;
    }
    setState('edit');
    setError(
      res?.status === 429
        ? 'Ya nos escribiste varias veces hoy. Puedes enviar otro mensaje mañana.'
        : 'No se pudo enviar. Tu texto sigue aquí: revisa tu conexión e inténtalo de nuevo.',
    );
  };

  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          class="back-btn"
          href="/perfil"
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            navigateBack('/perfil');
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Ayuda y reportes</h1>
        </div>
      </header>

      <section class="card" aria-label="Escríbenos">
        <h2>Escríbenos</h2>
        {state === 'sent' ? (
          <>
            <p role="status">
              Recibimos tu mensaje. Gracias. Si hace falta, te contestamos al correo con el que entras.
            </p>
            <button type="button" class="btn full" onClick={() => setState('edit')}>
              Escribir otro
            </button>
          </>
        ) : (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <div class="chips" role="radiogroup" aria-label="De qué se trata">
              {FEEDBACK_KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  class={kind === k ? 'chip on' : 'chip'}
                  onClick={() => setKind(k)}
                >
                  {FEEDBACK_LABEL[k]}
                </button>
              ))}
            </div>
            <label for="ayuda-msg">Cuéntanos</label>
            <textarea
              id="ayuda-msg"
              rows={5}
              maxLength={FEEDBACK_MAX}
              value={message}
              aria-describedby="ayuda-nota"
              onInput={(e) => {
                setMessage(e.currentTarget.value);
                setError('');
              }}
            />
            <p class="muted" id="ayuda-nota">
              Si algo falla, dinos en qué pantalla y qué esperabas. Enviamos también tu correo y el modelo de tu
              teléfono. No incluyas datos de salud si no hacen falta.
            </p>
            {isCrisisQuestion(message) && (
              <p class="banner" role="status">
                Aquí no contestamos al momento. {CRISIS_RESOURCES_LINE}
              </p>
            )}
            {error && (
              <p class="error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" class="btn primary full" disabled={state === 'sending'}>
              {state === 'sending' ? 'Enviando…' : 'Enviar'}
            </button>
          </form>
        )}
        <p class="muted help-alt">
          También puedes escribir a <a href={`mailto:${CONTACTO}`}>{CONTACTO}</a>.
        </p>
      </section>

      <section class="card" aria-label="Preguntas frecuentes">
        <h2>Preguntas frecuentes</h2>
        <details class="faq">
          <summary>Una comida quedó mal, ¿cómo la corrijo?</summary>
          <p>
            En <a href="/">Hoy</a>, busca la comida y toca «Editar». Ahí cambias alimentos y cantidades.
          </p>
        </details>
        <details class="faq">
          <summary>La lectura con IA no responde</summary>
          <p>
            Puede que hayas llegado al límite de hoy, que falte tu permiso de datos de salud o que no haya señal.
            Mientras tanto puedes buscar los alimentos y registrarlos a mano.
          </p>
        </details>
        <details class="faq">
          <summary>¿Qué pasa si registro sin señal?</summary>
          <p>Se guarda en tu teléfono y sube a tu cuenta cuando vuelva la conexión. No cierres sesión antes de eso.</p>
        </details>
        <details class="faq">
          <summary>¿Cómo descargo o borro mis datos?</summary>
          <p>
            En <a href="/perfil/datos">Datos y seguridad</a> puedes exportar una copia o eliminar tu cuenta.
          </p>
        </details>
      </section>
    </main>
  );
}
