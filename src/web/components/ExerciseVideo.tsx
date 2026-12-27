import { useEffect, useRef, useState } from 'preact/hooks';
import type { ExerciseVideo as ExerciseVideoData } from '../../shared/exercise-videos';

const SLOW = 0.5;
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Video MP4 en bucle del ejercicio. Respeta movimiento reducido y se pausa fuera de pantalla o con la rutina en pausa. */
export function ExerciseVideo({
  video,
  name,
  poster,
  paused = false,
  holding = false,
  onError,
}: {
  video: ExerciseVideoData;
  name: string;
  poster?: string;
  paused?: boolean;
  holding?: boolean;
  onError: () => void;
}) {
  const steady = holding && video.hold_at_s != null;
  const [playing, setPlaying] = useState(() => !reducedMotion());
  const [slow, setSlow] = useState(false);
  const [inView, setInView] = useState(typeof IntersectionObserver === 'undefined');
  const box = useRef<HTMLDivElement>(null);
  const el = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const node = box.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) setInView(entry.isIntersecting);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const media = el.current;
    if (!media) return;
    media.playbackRate = slow ? SLOW : 1;
  }, [slow, video.url]);

  useEffect(() => {
    const media = el.current;
    if (!media) return;
    if (steady) {
      media.pause();
      media.currentTime = video.hold_at_s!;
      return;
    }
    if (paused || !playing || !inView) {
      media.pause();
      return;
    }
    let cancelled = false;
    media.play()?.catch((err: unknown) => {
      if (!cancelled && (err as { name?: string } | null)?.name !== 'AbortError') setPlaying(false);
    });
    return () => {
      cancelled = true;
    };
  }, [video.url, video.hold_at_s, paused, steady, playing, inView]);

  return (
    <div class="ex-anim ex-video" ref={box}>
      <video
        ref={el}
        src={video.url}
        poster={poster}
        muted
        loop
        playsInline
        preload="metadata"
        aria-label={`Video de ${name}`}
        onError={onError}
        onLoadedMetadata={() => {
          const media = el.current;
          if (!media) return;
          media.playbackRate = slow ? SLOW : 1;
          if (steady) {
            media.pause();
            media.currentTime = video.hold_at_s!;
          }
        }}
      />
      {!paused && !steady && (
        <div class="ex-anim-bar">
          <button type="button" aria-pressed={slow} aria-label={`Lento: ${name}`} onClick={() => setSlow(!slow)}>
            Lento
          </button>
          <button
            type="button"
            aria-label={`${playing ? 'Pausar' : 'Ver'} movimiento de ${name}`}
            onClick={() => setPlaying(!playing)}
          >
            {playing ? '❚❚' : '▶'}
          </button>
        </div>
      )}
    </div>
  );
}
