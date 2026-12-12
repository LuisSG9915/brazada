import { useEffect, useState } from 'preact/hooks';

/** Fotos de inicio y final del ejercicio, alternándose como animación simple (estáticas si se pide menos movimiento). */
export function ExerciseImages({ name, images, paused = false }: { name: string; images: string[]; paused?: boolean }) {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (paused || images.length < 2 || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    const t = setInterval(() => setFrame((f) => (f + 1) % images.length), 1100);
    return () => clearInterval(t);
  }, [images.length, paused]);
  if (!images.length) return null;
  return (
    <div class="ex-images">
      {images.map((src, i) => (
        <img src={src} alt={`${name}: ${i === 0 ? 'inicio' : 'final'} del movimiento`} loading="lazy" width={850} height={569}
          class={i === frame ? 'on' : ''} />
      ))}
    </div>
  );
}
