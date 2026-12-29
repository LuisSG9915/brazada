import { effortRep } from '../../shared/motivation';
import { whenQuiet } from '../motivation';
import { createPortal } from 'preact/compat';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { videoOf, type ExerciseVideo } from '../../shared/exercise-videos';
import { frame } from '../exercise-anim';
import { repAt, rhythmOf, type Rhythm } from '../exercise-anim/reps';
import { cuesOf } from '../exercise-anim/cues';
import {
  MIN_CUE_S,
  TEMPO_RATE,
  countInCue,
  isGuided,
  isTwoMore,
  repCue,
  sideCue,
  type MoveVoice,
  type Tempo,
} from '../rhythm-cues';
import { clipsFor } from '../voz-clips';
import { speakCue, type AudioProfile, type SoundMode } from '../workout-audio';

const FRAME_S = 1 / 32;
const R = 92;
const LENGTH = 2 * Math.PI * R;
export const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Reloj por cuadros. Con tope, al volver de segundo plano sigue donde iba en vez de saltarse repeticiones. */
function useFrames(on: boolean, step: (dt: number) => void) {
  const fn = useRef(step);
  fn.current = step;
  useEffect(() => {
    if (!on || typeof requestAnimationFrame !== 'function') return;
    let id = 0,
      last = performance.now(),
      pending = 0;
    const tick = () => {
      const now = performance.now();
      pending += Math.min(0.25, (now - last) / 1000);
      last = now;
      if (pending >= FRAME_S) {
        const dt = pending;
        pending = 0;
        fn.current(dt);
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [on]);
}

/** Muñeco (o foto) dentro del anillo. Se dibuja por referencia: nada de esto pasa por el estado en cada cuadro. */
function useFigure(r: Rhythm, images: string[]) {
  const svg = useRef<SVGSVGElement>(null);
  const photo = useRef<HTMLImageElement>(null);
  const [caption, setCaption] = useState('');
  const draw = (t: number) => {
    if (r.move) {
      const f = frame(r.move, t);
      if (svg.current) svg.current.innerHTML = f.svg;
      setCaption(f.text);
    } else if (photo.current && images.length > 1) {
      const src = images[repAt(r, t).part < 0.5 ? 0 : 1]!;
      if (photo.current.getAttribute('src') !== src) photo.current.setAttribute('src', src);
    }
  };
  const figure = (name: string) =>
    r.move ? (
      <svg
        ref={svg}
        class="stage-figure"
        viewBox={r.move.box.join(' ')}
        role="img"
        aria-label={`Animación de ${name}`}
      />
    ) : images[0] ? (
      <img ref={photo} class="stage-figure stage-photo" src={images[0]} alt={name} />
    ) : null;
  return { draw, caption, figure };
}

/** Video MP4 del ejercicio dentro del anillo; aplica ritmo, pausa y cuadro fijo en isométricos. */
function StageVideo({
  video,
  name,
  poster,
  rate,
  playing,
  holdAt,
  onError,
}: {
  video: ExerciseVideo;
  name: string;
  poster?: string;
  rate: number;
  playing: boolean;
  holdAt?: number;
  onError: () => void;
}) {
  const el = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const media = el.current;
    if (!media) return;
    media.playbackRate = rate;
  }, [rate, video.url]);

  useEffect(() => {
    const media = el.current;
    if (!media) return;
    if (holdAt != null) {
      media.pause();
      media.currentTime = holdAt;
      return;
    }
    if (!playing) {
      media.pause();
      return;
    }
    media.play()?.catch(() => undefined);
  }, [video.url, playing, holdAt]);

  return (
    <video
      ref={el}
      class="stage-figure stage-video"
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
        media.playbackRate = rate;
        if (holdAt != null) {
          media.pause();
          media.currentTime = holdAt;
        }
      }}
    />
  );
}

export function StageRing({
  part,
  tone,
  arc,
  children,
}: {
  part?: number;
  tone?: 'last' | 'rest';
  arc?: preact.RefObject<SVGCircleElement | null>;
  children?: preact.ComponentChildren;
}) {
  return (
    <div class={`stage-ring${tone ? ` ${tone}` : ''}`}>
      <svg class="stage-arc" viewBox="0 0 200 200" aria-hidden="true">
        <circle cx="100" cy="100" r={R} />
        <circle
          ref={arc}
          class="on"
          cx="100"
          cy="100"
          r={R}
          stroke-dasharray={LENGTH}
          stroke-dashoffset={LENGTH * (1 - Math.max(0, Math.min(1, part ?? 0)))}
        />
      </svg>
      {children}
    </div>
  );
}

/** «3, 2, 1» a pantalla completa; tocarlo pausa. Con lector de pantalla se usa el botón «Pausar» de siempre, que sigue ahí. */
export function CountIn({
  left,
  label,
  onPause,
  onSkip,
}: {
  left: number;
  label: string;
  onPause: () => void;
  onSkip?: () => void;
}) {
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div class="count-in" aria-hidden="true" onClick={onPause}>
      <p>{label}</p>
      <strong key={left} class="num">
        {left}
      </strong>
      <span>Toca para pausar</span>
      {/* Para el lector de pantalla el mismo botón está en la rutina, debajo. */}
      {onSkip && (
        <button
          type="button"
          class="btn"
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            onSkip();
          }}
        >
          Empezar ya
        </button>
      )}
    </div>,
    document.body,
  );
}

type Stage = 'idle' | 'count' | 'run' | 'done';
/** Segundos para cambiar de lado antes del 3-2-1. */
const SIDE_S = 6;
const COUNT_S = 3;

/**
 * Serie con ritmo: el muñeco hace las repeticiones, el anillo y el número avanzan con él.
 * Solo marca el paso: no registra nada ni cierra la serie. Se reinicia con otra `key`.
 */
export function RepStage({
  id,
  name,
  images,
  target,
  start,
  kick,
  tempo,
  moveVoice = 'off',
  paused,
  sound,
  profile,
  onWaiting,
  onBegin,
  onPause,
  onMilestone,
  onEffort,
}: {
  id: string;
  name: string;
  images: string[];
  target: number;
  /** ¿Falta que la persona empiece? Decide qué botón manda. */
  onWaiting: (waiting: boolean) => void;
  /** La persona empezó el conteo: si la rutina estaba en pausa, sigue. */
  onBegin: () => void;
  onPause: () => void;
  /** Hitos para el lector de pantalla. */
  onMilestone: (text: string) => void;
  /** A media serie, justo después de un número, cabe una frase corta. */
  onEffort?: () => void;
  /** Cómo entra: espera un toque, cuenta 3-2-1 o arranca (la cuenta ya se dio en el descanso). */
  start: 'idle' | 'count' | 'run';
  /** Cambia para empezar desde fuera (audífonos). */
  kick: number;
  tempo: Tempo;
  /** Decir «bajamos», «subimos» según la fase. */
  moveVoice?: MoveVoice;
  paused: boolean;
  sound: SoundMode;
  profile: AudioProfile;
}) {
  const rhythm = useMemo(() => rhythmOf(id), [id]);
  const video = useMemo(() => videoOf(id) ?? null, [id]);
  const [videoFailed, setVideoFailed] = useState(false);
  useEffect(() => {
    setVideoFailed(false);
  }, [id]);
  const { draw, caption, figure } = useFigure(rhythm, images);
  const still = useMemo(reducedMotion, []);
  const counting = tempo !== 'off' && target > 0;
  const cues = useMemo(() => cuesOf(id), [id]);
  /** Se puede decir: cabe en la fase a este ritmo y tiene su audio. */
  const canSay = (c: (typeof cues)[number]) => c.seconds / TEMPO_RATE[tempo] >= MIN_CUE_S && clipsFor(c.word) != null;
  const naming = counting && sound === 'voice' && moveVoice !== 'off' && cues.some(canSay);
  const [stage, setStage] = useState<Stage>(still ? 'idle' : start);
  // El video corre libre y no se sabe cuándo baja o sube: mientras la voz lo nombra, se ve la figura, que va con ella.
  const showVideo = Boolean(video && !videoFailed && !(naming && (stage === 'count' || stage === 'run')));
  const [rep, setRep] = useState(0);
  const [side, setSide] = useState(1);
  const [left, setLeft] = useState(COUNT_S);
  /** Lo mismo que el estado, al día entre cuadros: un cuadro puede llegar antes que el render. */
  const live = useRef<{ stage: Stage; rep: number; side: number }>({ stage, rep, side });
  const go = (next: Partial<{ stage: Stage; rep: number; side: number }>) => {
    Object.assign(live.current, next);
    if (next.stage) setStage(next.stage);
    if (next.rep != null) setRep(next.rep);
    if (next.side) setSide(next.side);
  };
  const time = useRef(0);
  /** Fases con palabra que ya empezaron desde el segundo 0. */
  const named = useRef(0);
  const countdown = useRef(COUNT_S);
  const arc = useRef<SVGCircleElement>(null);
  const setArc = (part: number) =>
    arc.current?.setAttribute('stroke-dashoffset', String(LENGTH * (1 - Math.max(0, Math.min(1, part)))));

  const repSeconds = rhythm.cycle / rhythm.ends.length / TEMPO_RATE[tempo];
  const half = rhythm.sides === 'half' ? Math.ceil(target / 2) : 0;
  const effortAt =
    counting && sound === 'voice' && onEffort
      ? effortRep({
          target,
          repSeconds,
          namesNext: (n) => naming && isGuided(moveVoice, half && n >= half ? n - half : n),
        })
      : null;
  const cancelEffort = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => cancelEffort.current?.(), []);

  /** Dice la palabra de la fase que acaba de empezar. */
  function nameMove(done: number) {
    const loops = Math.floor(time.current / rhythm.cycle + 1e-9);
    const within = time.current - loops * rhythm.cycle;
    const passed = loops * cues.length + cues.filter((c) => c.at <= within + 1e-6).length;
    if (passed <= named.current) return;
    named.current = passed;
    // Con el cambio a la mitad, el segundo lado también empieza con palabras.
    const cue = cues[(passed - 1) % cues.length]!;
    if (naming && canSay(cue) && isGuided(moveVoice, half && done >= half ? done - half : done))
      speakCue(cue.word, profile);
  }

  function begin() {
    time.current = 0;
    named.current = 0;
    countdown.current = COUNT_S;
    setLeft(COUNT_S);
    setArc(0);
    countInCue(COUNT_S, sound, profile);
    go({ stage: 'count', rep: 0, side: 1 });
    onBegin();
  }

  useEffect(() => {
    draw(0);
    if (!still && counting && start === 'count') countInCue(COUNT_S, sound, profile);
  }, []);
  // Solo un toque nuevo: el de otra serie no debe arrancar esta.
  const seenKick = useRef(kick);
  useEffect(() => {
    if (kick === seenKick.current) return;
    seenKick.current = kick;
    if (counting && (stage === 'idle' || stage === 'done')) begin();
  }, [kick]);
  // Al apagar el conteo se olvida lo contado: si no, al volver saltaría todo lo que se movió mientras tanto.
  useEffect(() => {
    if (counting) return;
    time.current = 0;
    named.current = 0;
    setArc(0);
    go({ stage: 'idle', rep: 0, side: 1 });
  }, [counting]);

  const active = counting ? stage : 'idle';
  const videoPlaying = !paused && active !== 'done' && (active === 'run' || active === 'count' || !still);
  useEffect(() => {
    if (!showVideo) draw(time.current);
  }, [showVideo, id]);
  useEffect(() => {
    onWaiting(counting && stage === 'idle');
  }, [counting, stage]);
  // Sin contar, el movimiento se repite como muestra; con movimiento reducido, solo si la persona lo pidió.
  const moving = active === 'run' || active === 'count' || !still;
  useFrames(!paused && moving, (dt) => {
    const now = counting ? live.current.stage : 'idle';
    if (now === 'count') {
      const before = Math.ceil(countdown.current);
      countdown.current -= dt;
      const next = Math.max(0, Math.ceil(countdown.current));
      if (next === before) return;
      setLeft(next);
      if (next <= COUNT_S) countInCue(next, sound, profile);
      if (next === 0) {
        time.current = 0;
        named.current = 0;
        go({ stage: 'run' });
      }
      return;
    }
    time.current += dt * TEMPO_RATE[tempo];
    draw(time.current);
    if (now !== 'run') return;
    const { done, part } = repAt(rhythm, time.current);
    setArc((done + part) / target);
    if (done === live.current.rep) {
      nameMove(done);
      return;
    }
    go({ rep: Math.min(done, target) });
    if (done < target) {
      if (half && done === half) {
        sideCue(sound, profile);
        onMilestone('Cambia de lado.');
      } else {
        const before = half && done > half ? done - half : done;
        repCue(done, target, repSeconds, sound, profile, naming && isGuided(moveVoice, before - 1));
        // El número dura cerca de un segundo: la frase espera a que acabe.
        if (done === effortAt) cancelEffort.current = whenQuiet(() => onEffort?.(), 150, 1500);
      }
      nameMove(done);
      return;
    }
    if (rhythm.sides === 'after' && live.current.side === 1) {
      sideCue(sound, profile);
      onMilestone('Cambia de lado.');
      setArc(0);
      countdown.current = SIDE_S;
      setLeft(SIDE_S);
      go({ stage: 'count', rep: 0, side: 2 });
      return;
    }
    repCue(target, target, 2, sound, profile);
    time.current = 0;
    go({ stage: 'done' });
    onMilestone('Conteo completo. Toca «Terminé la serie».');
  });

  const lastTwo = active === 'run' && target >= 5 && rep >= target - 2;
  const swap = rhythm.sides === 'half' && active === 'run' && rep === Math.ceil(target / 2);
  const line =
    active === 'done'
      ? '¡Listo! Toca «Terminé la serie».'
      : swap
        ? 'Cambia de lado'
        : isTwoMore(rep, target) && active === 'run'
          ? '¡Dos más!'
          : caption;
  return (
    <div class={`stage${lastTwo || active === 'done' ? ' last' : ''}`}>
      <StageRing arc={arc} tone={lastTwo || active === 'done' ? 'last' : undefined}>
        {showVideo ? (
          <StageVideo
            video={video!}
            name={name}
            poster={images[0]}
            rate={TEMPO_RATE[tempo]}
            playing={videoPlaying}
            onError={() => setVideoFailed(true)}
          />
        ) : (
          figure(name)
        )}
      </StageRing>
      {counting && (
        <p class="stage-count num" aria-hidden="true">
          <strong key={rep}>{active === 'done' ? target : rep}</strong>
          <span> / {target}</span>
          {rhythm.sides === 'after' && active !== 'idle' && <em>Lado {side} de 2</em>}
        </p>
      )}
      <p class="stage-line" aria-hidden="true">
        {line}
      </p>
      {counting && (active === 'idle' || active === 'done') && (
        <button type="button" class={active === 'idle' ? 'btn primary' : 'link'} onClick={begin}>
          {active === 'idle' ? 'Empezar con ritmo' : 'Repetir el conteo'}
        </button>
      )}
      {active === 'count' && !paused && (
        <CountIn left={left} label={side === 2 ? 'Cambia de lado' : name} onPause={onPause} />
      )}
    </div>
  );
}

/** Pasos por tiempo: el mismo anillo con su cronómetro. La postura se queda quieta mientras corre. */
export function TimedStage({
  id,
  name,
  images,
  part,
  holding,
  paused,
  note,
  children,
}: {
  id: string;
  name: string;
  images: string[];
  part: number;
  holding: boolean;
  paused: boolean;
  /** Lado que toca; manda sobre la descripción del movimiento. */ note?: string | null;
  children: preact.ComponentChildren;
}) {
  const rhythm = useMemo(() => rhythmOf(id), [id]);
  const video = useMemo(() => videoOf(id) ?? null, [id]);
  const [videoFailed, setVideoFailed] = useState(false);
  useEffect(() => {
    setVideoFailed(false);
  }, [id]);
  const showVideo = Boolean(video && !videoFailed);
  const holdAt = holding ? video?.hold_at_s : undefined;
  const { draw, caption, figure } = useFigure(rhythm, images);
  const time = useRef(0);
  const steadyAt = holding ? rhythm.move?.steadyAt : undefined;
  useEffect(() => {
    time.current = steadyAt ?? 0;
    draw(time.current);
  }, [id, steadyAt]);
  useEffect(() => {
    if (!showVideo) draw(time.current);
  }, [showVideo]);
  useFrames(!paused && steadyAt == null && !reducedMotion(), (dt) => {
    time.current += dt;
    draw(time.current);
  });
  return (
    <div class="stage">
      <StageRing part={part}>
        {showVideo ? (
          <StageVideo
            video={video!}
            name={name}
            poster={images[0]}
            rate={1}
            playing={!paused && holdAt == null && !reducedMotion()}
            holdAt={holdAt}
            onError={() => setVideoFailed(true)}
          />
        ) : (
          figure(name)
        )}
      </StageRing>
      {children}
      <p class="stage-line" aria-hidden="true">
        {note ?? caption}
      </p>
    </div>
  );
}
