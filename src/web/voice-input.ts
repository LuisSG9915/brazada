import { aiConsentMessage } from './consent-message';
import { useEffect, useRef, useState } from 'preact/hooks';
import { apiJson } from './api';
import { startRecording, type Recording } from './voice';

/**
 * Dictado para registrar comida: graba, transcribe en el servidor y entrega el texto.
 * El estado de grabación/transcripción vive aquí; el texto transcrito y los errores
 * los entrega quien llama (la pantalla los muestra en su nota). Quien llama decide
 * además limpiar su nota al empezar (ver `toggleVoice` en la pantalla).
 */
export function useVoiceInput(onTranscript: (text: string) => void, onError: (msg: string) => void) {
  const [recording, setRecording] = useState<Recording | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const recordingRef = useRef<Recording | null>(null);
  const mountedRef = useRef(true);

  // Al desmontar: nada de estados fuera de pantalla y la grabación activa se cancela.
  useEffect(
    () => () => {
      mountedRef.current = false;
      recordingRef.current?.cancel();
      recordingRef.current = null;
    },
    [],
  );

  async function finishRecording(rec: Recording) {
    if (recordingRef.current !== rec) return;
    recordingRef.current = null;
    setRecording(null);
    setTranscribing(true);
    try {
      const audio = await rec.stop();
      const r = await apiJson<{ text?: string; error?: string }>('/api/meals/transcribe', {
        method: 'POST',
        body: JSON.stringify({ audio }),
      });
      if (!mountedRef.current) return;
      if (r.text) onTranscript(r.text);
      else onError('No te entendimos. Intenta hablar más cerca del micrófono o escríbelo.');
    } catch (err) {
      if (!mountedRef.current) return;
      const status = (err as { status?: number }).status;
      onError(
        aiConsentMessage(err) ??
          (status === 429
            ? 'Llegaste al límite de usos de IA de hoy. Escríbelo o usa Frecuentes.'
            : 'Dictar necesita conexión. Escríbelo o usa Frecuentes.'),
      );
    } finally {
      if (mountedRef.current) setTranscribing(false);
    }
  }

  async function toggleVoice() {
    if (recordingRef.current) {
      await finishRecording(recordingRef.current);
      return;
    }
    try {
      let autoStopped = false;
      let started: Recording | null = null;
      const rec = await startRecording(() => {
        if (started) void finishRecording(started);
        else autoStopped = true;
      });
      started = rec;
      if (!mountedRef.current) {
        rec.cancel();
        return;
      }
      recordingRef.current = rec;
      setRecording(rec);
      if (autoStopped) void finishRecording(rec);
    } catch {
      if (mountedRef.current) onError('No pudimos usar el micrófono. Revisa el permiso del navegador o escríbelo.');
    }
  }

  return { recording, transcribing, toggleVoice };
}
