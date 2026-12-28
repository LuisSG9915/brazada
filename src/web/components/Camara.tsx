import { buzz } from '../vibration';
import { useEffect, useRef, useState } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { getDetector } from '../barcode';
import { isValidBarcode } from '../../shared/barcode';
import { compressMealPhoto } from '../image';
import { useBackHandler } from '../back';
import { useDialogFocus } from '../a11y';

type ScanProps = { mode: 'scan'; onCode: (code: string) => void; onClose: () => void };
type PhotoProps = { mode: 'photo'; onPhoto: (dataUrl: string) => void; onClose: () => void; maxDim?: number };
type Props = ScanProps | PhotoProps;

const SCAN_EVERY_MS = 200;

/** Cámara a pantalla completa: escanea códigos de producto en vivo o toma una foto. Sin permiso, vuelve al selector de archivos. */
export function Camara(props: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [fallback, setFallback] = useState(false);
  const [manual, setManual] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const maxDim = props.mode === 'photo' ? (props.maxDim ?? 1600) : 1600;

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  const onCloseRef = useRef(props.onClose);
  onCloseRef.current = props.onClose;

  useBackHandler(true, () => {
    stopCamera();
    onCloseRef.current();
  });

  const dialogRef = useDialogFocus<HTMLDivElement>(true, () => {
    stopCamera();
    onCloseRef.current();
  });

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setInterval> | undefined;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
        if (!alive) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();
      } catch {
        stopCamera();
        if (alive) setFallback(true);
        return;
      }
      if (props.mode !== 'scan') return;
      const detector = await getDetector().catch(() => null);
      if (!detector) {
        stopCamera();
        if (alive) setFallback(true);
        return;
      }
      let last = '';
      let scanning = false;
      let done = false;
      timer = setInterval(async () => {
        const video = videoRef.current;
        if (done || scanning || !video || video.readyState < 2) return;
        scanning = true;
        try {
          const found = (await detector.detect(video)).map((b) => b.rawValue).find(isValidBarcode) ?? '';
          if (found && found === last && !done) {
            done = true;
            clearInterval(timer);
            buzz(80);
            stopCamera();
            props.onCode(found);
          }
          last = found;
        } catch {
          last = '';
        } finally {
          scanning = false;
        }
      }, SCAN_EVERY_MS);
    })();
    return () => {
      alive = false;
      clearInterval(timer);
      stopCamera();
    };
  }, []);

  function close() {
    stopCamera();
    props.onClose();
  }

  async function deliver(blob: Blob) {
    if (props.mode !== 'photo') return;
    setBusy(true);
    setError('');
    try {
      const dataUrl = await compressMealPhoto(blob, maxDim, 0.85);
      stopCamera();
      props.onPhoto(dataUrl);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'No pudimos preparar la imagen.');
    } finally {
      setBusy(false);
    }
  }

  function shoot() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setError('La cámara todavía está cargando. Espera un segundo e intenta de nuevo.');
      return;
    }
    setError('');
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')?.drawImage(video, 0, 0);
    canvas.toBlob(
      (b) => {
        if (b) void deliver(b);
      },
      'image/jpeg',
      0.92,
    );
  }

  function useManual(e: Event) {
    e.preventDefault();
    const code = manual.trim();
    if (!isValidBarcode(code)) {
      setError('Revisa el número: no parece un código de barras válido.');
      return;
    }
    setError('');
    if (props.mode === 'scan') props.onCode(code);
  }

  return createPortal(
    <div
      ref={dialogRef}
      class="camara"
      role="dialog"
      aria-modal="true"
      aria-label={props.mode === 'scan' ? 'Escanear código de barras' : 'Tomar foto'}
      tabIndex={-1}
    >
      {!fallback && <video ref={videoRef} class="camara-video" playsInline muted autoPlay />}
      {!fallback && props.mode === 'scan' && <div class="camara-guia" aria-hidden="true" />}
      <div class="camara-panel">
        {!fallback && props.mode === 'scan' && <p>Apunta al código de barras del empaque.</p>}
        {!fallback && props.mode === 'photo' && (
          <button type="button" class="btn primary full" onClick={shoot} disabled={busy}>
            {busy ? 'Preparando…' : 'Tomar foto'}
          </button>
        )}
        {fallback && props.mode === 'scan' && (
          <form onSubmit={useManual}>
            <p>No pudimos abrir la cámara. Escribe el número que aparece bajo las barras.</p>
            <label for="cam-code">Código de barras</label>
            <input
              id="cam-code"
              inputMode="numeric"
              value={manual}
              onInput={(e) => setManual((e.target as HTMLInputElement).value)}
            />
            <button class="btn primary full">Usar código</button>
          </form>
        )}
        {fallback && props.mode === 'photo' && (
          <div>
            <p>No pudimos abrir la cámara. Elige una foto.</p>
            <input
              type="file"
              accept="image/*"
              aria-label="Elegir foto"
              disabled={busy}
              onChange={(e) => {
                const f = (e.target as HTMLInputElement).files?.[0];
                if (f) void deliver(f);
              }}
            />
          </div>
        )}
        {error && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
        <button type="button" class="btn full" onClick={close}>
          Cerrar
        </button>
      </div>
    </div>,
    document.body,
  );
}
