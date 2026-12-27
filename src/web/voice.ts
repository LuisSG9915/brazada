/** Grabación de voz con MediaRecorder (Android Chrome: webm/opus). Devuelve un data URL listo para /api/meals/transcribe. */
export const MAX_RECORDING_MS = 45_000;

export function voiceSupported(): boolean {
  return (
    typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'
  );
}

export type Recording = { stop: () => Promise<string>; cancel: () => void };

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error('No se pudo leer el audio.'));
    r.readAsDataURL(blob);
  });
}

export async function startRecording(onAutoStop?: () => void): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const rec = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  const release = () => stream.getTracks().forEach((t) => t.stop());
  let settled = false;
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const finished = new Promise<Blob>((resolve, reject) => {
    rec.onstop = () => {
      clearTimeout(timer);
      release();
      if (settled) return;
      settled = true;
      resolve(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
    };
    rec.onerror = (e: Event) => {
      clearTimeout(timer);
      release();
      if (settled) return;
      settled = true;
      if (cancelled) {
        resolve(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
        return;
      }
      const err = (e as { error?: Error }).error ?? new Error('Error al grabar audio.');
      reject(err);
    };
  });
  finished.catch(() => undefined);
  rec.start();
  timer = setTimeout(() => {
    if (rec.state === 'recording') {
      rec.stop();
      onAutoStop?.();
    }
  }, MAX_RECORDING_MS);
  return {
    async stop() {
      clearTimeout(timer);
      if (rec.state === 'recording') rec.stop();
      return blobToDataUrl(await finished);
    },
    cancel() {
      cancelled = true;
      clearTimeout(timer);
      if (rec.state === 'recording') rec.stop();
      release();
    },
  };
}
