import { useEffect, useRef, useState } from 'preact/hooks';
import { videoOf } from '../../shared/exercise-videos';
import { animationOf } from '../exercise-anim';
import { ExerciseAnim } from './ExerciseAnim';
import { ExerciseVideo } from './ExerciseVideo';

/** Fotos de inicio y final del ejercicio, alternándose como animación simple (estáticas si se pide menos movimiento o fuera de pantalla).
 *  Cada foto dice si es el inicio o el final, y la persona puede pausar en una pose. */
const HOLD_MS = 1800;
const STEP = ['1 · Inicio', '2 · Final'];

function Photos({ name, images, paused = false }: { name: string; images: string[]; paused?: boolean }) {
  const [frame, setFrame] = useState(0);
  const [inView, setInView] = useState(true);
  const [held, setHeld] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const hasImages = images.length > 0;

  useEffect(() => {
    const el = containerRef.current;
    if (!hasImages || !el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setInView(entry.isIntersecting);
      },
      { threshold: 0 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasImages]);

  useEffect(() => {
    if (
      paused ||
      held ||
      !inView ||
      images.length < 2 ||
      (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
    )
      return;
    const t = setInterval(() => setFrame((f) => (f + 1) % images.length), HOLD_MS);
    return () => clearInterval(t);
  }, [images.length, paused, held, inView]);
  if (!hasImages) return null;
  return (
    <div class="ex-images" ref={containerRef}>
      {images.map((src, i) => (
        <figure key={src} class={i === frame ? 'on' : ''}>
          <img
            src={src}
            alt={`${name}: ${i === 0 ? 'inicio' : 'final'} del movimiento`}
            loading="lazy"
            width={850}
            height={569}
            class={i === frame ? 'on' : ''}
          />
          {images.length > 1 && <figcaption class="ex-step">{STEP[i] ?? `${i + 1}`}</figcaption>}
        </figure>
      ))}
      {images.length > 1 && !paused && (
        <button
          type="button"
          class="ex-hold"
          aria-label={held ? `Ver movimiento de ${name}` : `Pausar movimiento de ${name}`}
          onClick={() => setHeld((h) => !h)}
        >
          {held ? '▶' : '❚❚'}
        </button>
      )}
    </div>
  );
}

/** Cómo se hace el ejercicio: video MP4 si existe; si no, animación SVG; si no, fotos. `photosToggle` deja cambiar a fotos. */
export function ExerciseImages({
  id,
  name,
  images,
  paused,
  holding,
  photosToggle = false,
}: {
  id?: string;
  name: string;
  images: string[];
  paused?: boolean;
  holding?: boolean;
  photosToggle?: boolean;
}) {
  const [photos, setPhotos] = useState(false);
  const [failedId, setFailedId] = useState<string | null>(null);
  useEffect(() => {
    setFailedId((prev) => (prev === null || prev === id ? prev : null));
  }, [id]);
  const videoFailed = failedId === id;
  const video = id ? videoOf(id) : undefined;
  const showVideo = Boolean(video && !videoFailed);
  const move = id ? animationOf(id) : undefined;
  if (!showVideo && !move) return <Photos name={name} images={images} paused={paused} />;
  return (
    <>
      {photos ? (
        <Photos name={name} images={images} paused={paused} />
      ) : showVideo ? (
        <ExerciseVideo
          video={video!}
          name={name}
          poster={images[0]}
          paused={paused}
          holding={holding}
          onError={() => setFailedId(id ?? null)}
        />
      ) : (
        <ExerciseAnim move={move!} name={name} paused={paused} holding={holding} />
      )}
      {photosToggle && images.length > 0 && (
        <button type="button" class="link" onClick={() => setPhotos(!photos)}>
          {photos ? (showVideo ? 'Ver video' : 'Ver animación') : 'Ver fotos'}
        </button>
      )}
    </>
  );
}
