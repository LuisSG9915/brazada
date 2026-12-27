import { useEffect, useRef, useState } from 'preact/hooks';
import { frame, totalSeconds, type Move } from '../exercise-anim';

const SLOW = 0.4;
/** Unos 30 cuadros por segundo bastan y gastan la mitad. */
const FRAME_S = 1 / 32;
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Movimiento completo en bucle. Con movimiento reducido espera a que la persona lo pida; fuera de pantalla se detiene. */
export function ExerciseAnim({
  move,
  name,
  paused = false,
  holding = false,
}: {
  move: Move;
  name: string;
  paused?: boolean;
  holding?: boolean;
}) {
  /** Con el tiempo de la serie corriendo, una postura que se aguanta no se mueve. */
  const steady = holding && move.steadyAt != null;
  const [playing, setPlaying] = useState(() => !reducedMotion());
  const [slow, setSlow] = useState(false);
  const [inView, setInView] = useState(typeof IntersectionObserver === 'undefined');
  const [phase, setPhase] = useState(() => frame(move, 0).text);
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const time = useRef(0);

  const draw = () => {
    const f = frame(move, time.current);
    if (svg.current) svg.current.innerHTML = f.svg;
    setPhase(f.text);
  };

  useEffect(() => {
    time.current = steady ? move.steadyAt! : 0;
    draw();
  }, [move, steady]);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) setInView(entry.isIntersecting);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (paused || steady || !playing || !inView) return;
    let id = 0;
    let last = performance.now();
    let pending = 0;
    const tick = () => {
      const now = performance.now();
      // Con tope, al volver de segundo plano el movimiento sigue donde iba.
      pending += Math.min(0.1, (now - last) / 1000);
      last = now;
      if (pending >= FRAME_S) {
        time.current = (time.current + pending * (slow ? SLOW : 1)) % totalSeconds(move);
        pending = 0;
        draw();
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [move, paused, steady, playing, inView, slow]);

  return (
    <div class="ex-anim" ref={box}>
      <svg ref={svg} viewBox={move.box.join(' ')} role="img" aria-label={`Animación de ${name}`} />
      <div class="ex-anim-bar">
        <p>{phase}</p>
        {!paused && !steady && (
          <>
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
          </>
        )}
      </div>
    </div>
  );
}
