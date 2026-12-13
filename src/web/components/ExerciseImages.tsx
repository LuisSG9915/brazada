import { useEffect, useRef, useState } from 'preact/hooks';

/** Fotos de inicio y final del ejercicio, alternándose como animación simple (estáticas si se pide menos movimiento o fuera de pantalla). */
export function ExerciseImages({ name, images, paused = false }: { name: string; images: string[]; paused?: boolean }) {
  const [frame, setFrame] = useState(0);
  const [inView, setInView] = useState(true);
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
    if (paused || !inView || images.length < 2 || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    const t = setInterval(() => setFrame((f) => (f + 1) % images.length), 1100);
    return () => clearInterval(t);
  }, [images.length, paused, inView]);
  if (!hasImages) return null;
  return (
    <div class="ex-images" ref={containerRef}>
      {images.map((src, i) => (
        <img src={src} alt={`${name}: ${i === 0 ? 'inicio' : 'final'} del movimiento`} loading="lazy" width={850} height={569}
          class={i === frame ? 'on' : ''} />
      ))}
    </div>
  );
}
