import { useEffect, useRef, useState } from 'preact/hooks';

/** Fotos de inicio y final del ejercicio, alternándose como animación simple (estáticas si se pide menos movimiento o fuera de pantalla).
 *  Cada foto dice si es el inicio o el final, y la persona puede pausar en una pose. */
const HOLD_MS = 1800;
const STEP = ['1 · Inicio', '2 · Final'];

export function ExerciseImages({ name, images, paused = false }: { name: string; images: string[]; paused?: boolean }) {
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
    if (paused || held || !inView || images.length < 2 || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    const t = setInterval(() => setFrame((f) => (f + 1) % images.length), HOLD_MS);
    return () => clearInterval(t);
  }, [images.length, paused, held, inView]);
  if (!hasImages) return null;
  return (
    <div class="ex-images" ref={containerRef}>
      {images.map((src, i) => (
        <figure key={src} class={i === frame ? 'on' : ''}>
          <img src={src} alt={`${name}: ${i === 0 ? 'inicio' : 'final'} del movimiento`} loading="lazy" width={850} height={569}
            class={i === frame ? 'on' : ''} />
          {images.length > 1 && <figcaption class="ex-step">{STEP[i] ?? `${i + 1}`}</figcaption>}
        </figure>
      ))}
      {images.length > 1 && !paused && (
        <button type="button" class="ex-hold" aria-label={held ? `Ver movimiento de ${name}` : `Pausar movimiento de ${name}`}
          onClick={() => setHeld((h) => !h)}>
          {held ? '▶' : '❚❚'}
        </button>
      )}
    </div>
  );
}
