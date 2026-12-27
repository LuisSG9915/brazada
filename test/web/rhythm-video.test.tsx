import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import type { ExerciseVideo } from '../../src/shared/exercise-videos';

const videoOverride = vi.hoisted(() => ({
  current: null as null | ((id: string) => ExerciseVideo | undefined),
}));

vi.mock('../../src/shared/exercise-videos', async (orig) => {
  const actual = await orig<typeof import('../../src/shared/exercise-videos')>();
  return {
    ...actual,
    videoOf: (id: string) => (videoOverride.current ? videoOverride.current(id) : actual.videoOf(id)),
  };
});

import { videoOf } from '../../src/shared/exercise-videos';
import { RepStage, TimedStage } from '../../src/web/components/RhythmStage';
import { TEMPO_RATE } from '../../src/web/rhythm-cues';

const PHOTOS = ['/ex/press/0.jpg', '/ex/press/1.jpg'];
const FRAMES = {
  toFake: [
    'Date',
    'setInterval',
    'clearInterval',
    'setTimeout',
    'clearTimeout',
    'performance',
    'requestAnimationFrame',
    'cancelAnimationFrame',
  ] as any,
};

const advance = (ms: number) =>
  act(async () => {
    vi.advanceTimersByTime(ms);
  });
const noop = () => undefined;

const baseRepProps = {
  id: 'ex_press_banca',
  name: 'Press de banca',
  images: PHOTOS,
  target: 5,
  start: 'idle' as const,
  kick: 0,
  tempo: 'normal' as const,
  paused: false,
  sound: 'mute' as const,
  profile: 'standard' as const,
  onWaiting: noop,
  onBegin: noop,
  onPause: noop,
  onMilestone: noop,
};

let playSpy: ReturnType<typeof vi.spyOn>;
let pauseSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  videoOverride.current = null;
  playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  videoOverride.current = null;
});

describe('RepStage con video', () => {
  it('renderiza <video> con atributos esperados y poster', () => {
    const { container } = render(<RepStage {...baseRepProps} />);
    const video = screen.getByLabelText('Video de Press de banca') as HTMLVideoElement;
    expect(video.tagName).toBe('VIDEO');
    expect(video.className).toBe('stage-figure stage-video');
    expect(video.muted).toBe(true);
    expect(video.loop).toBe(true);
    expect(video.playsInline).toBe(true);
    expect(video.getAttribute('poster')).toBe(PHOTOS[0]);
    expect(video.getAttribute('src')).toBe(videoOf('ex_press_banca')!.url);
    expect(container.querySelector('svg.stage-figure')).toBeNull();
  });

  it('aplica playbackRate = TEMPO_RATE[tempo] (slow, normal, fast) y al cargar metadatos', () => {
    const { rerender } = render(<RepStage {...baseRepProps} tempo="slow" />);
    const video = screen.getByLabelText('Video de Press de banca') as HTMLVideoElement;
    expect(video.playbackRate).toBe(TEMPO_RATE.slow);
    expect(video.playbackRate).toBe(0.75);

    rerender(<RepStage {...baseRepProps} tempo="normal" />);
    expect(video.playbackRate).toBe(TEMPO_RATE.normal);
    expect(video.playbackRate).toBe(1);

    rerender(<RepStage {...baseRepProps} tempo="fast" />);
    expect(video.playbackRate).toBe(TEMPO_RATE.fast);
    expect(video.playbackRate).toBe(1.3);

    video.playbackRate = 1;
    fireEvent(video, new Event('loadedmetadata'));
    expect(video.playbackRate).toBe(1.3);
  });

  it('corre en bucle como demo durante start="idle" y tempo="off" sin prefers-reduced-motion', () => {
    render(<RepStage {...baseRepProps} start="idle" tempo="off" />);
    expect(screen.getByLabelText('Video de Press de banca')).toBeTruthy();
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(pauseSpy).not.toHaveBeenCalled();
  });

  it('pausa cuando paused={true}, en prefers-reduced-motion (idle) y al terminar (done)', async () => {
    const { rerender, unmount } = render(<RepStage {...baseRepProps} paused />);
    expect(pauseSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).not.toHaveBeenCalled();

    rerender(<RepStage {...baseRepProps} paused={false} />);
    expect(playSpy).toHaveBeenCalledTimes(1);
    unmount();

    playSpy.mockClear();
    pauseSpy.mockClear();
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('reduce'),
      addEventListener: noop,
      removeEventListener: noop,
    }));
    const reduced = render(<RepStage {...baseRepProps} start="idle" />);
    expect(playSpy).not.toHaveBeenCalled();
    expect(pauseSpy).toHaveBeenCalledTimes(1);
    reduced.unmount();

    vi.unstubAllGlobals();
    playSpy.mockClear();
    pauseSpy.mockClear();
    vi.useFakeTimers(FRAMES);
    render(<RepStage {...baseRepProps} start="run" target={2} tempo="fast" />);
    expect(playSpy).toHaveBeenCalledTimes(1);

    await advance(25_000);
    expect(screen.getByText('¡Listo! Toca «Terminé la serie».')).toBeTruthy();
    expect(pauseSpy).toHaveBeenCalled();
  });

  it('avanza el contador de repeticiones con rhythmOf/repAt aunque no haya disparado loadeddata', async () => {
    vi.useFakeTimers(FRAMES);
    const { container } = render(<RepStage {...baseRepProps} start="run" target={3} tempo="fast" />);
    expect(container.querySelector('.stage-count strong')?.textContent).toBe('0');

    await advance(10_000);
    const rep = Number(container.querySelector('.stage-count strong')?.textContent);
    expect(rep).toBeGreaterThanOrEqual(1);
  });

  it('ante error en <video> cae al SVG sin perder rep ni estado stage', async () => {
    vi.useFakeTimers(FRAMES);
    const { container } = render(<RepStage {...baseRepProps} start="run" target={4} tempo="fast" />);
    await advance(8_000);
    const before = Number(container.querySelector('.stage-count strong')?.textContent);
    expect(before).toBeGreaterThanOrEqual(1);

    const video = screen.getByLabelText('Video de Press de banca');
    fireEvent(video, new Event('error'));

    expect(container.querySelector('video')).toBeNull();
    expect(screen.getByRole('img', { name: 'Animación de Press de banca' })).toBeTruthy();
    expect(Number(container.querySelector('.stage-count strong')?.textContent)).toBe(before);
    expect(screen.queryByRole('button', { name: 'Empezar con ritmo' })).toBeNull();
  });

  it('si play() rechaza no genera unhandledRejection', async () => {
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => {
      rejections.push(reason);
    };
    process.on('unhandledRejection', onRejection);
    playSpy.mockImplementation(() =>
      Promise.reject(Object.assign(new Error('NotAllowedError'), { name: 'NotAllowedError' })),
    );

    try {
      render(<RepStage {...baseRepProps} />);
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
      expect(rejections).toEqual([]);
    } finally {
      process.off('unhandledRejection', onRejection);
    }
  });
});

describe('TimedStage con video', () => {
  it('renderiza <video> y pausa cuando paused={true}', () => {
    const { rerender } = render(
      <TimedStage id="ex_press_banca" name="Press de banca" images={PHOTOS} part={0.5} holding={false} paused={false}>
        <p class="player-clock">0:30</p>
      </TimedStage>,
    );
    const video = screen.getByLabelText('Video de Press de banca') as HTMLVideoElement;
    expect(video.tagName).toBe('VIDEO');
    expect(video.className).toBe('stage-figure stage-video');
    expect(playSpy).toHaveBeenCalledTimes(1);

    rerender(
      <TimedStage id="ex_press_banca" name="Press de banca" images={PHOTOS} part={0.5} holding={false} paused>
        <p class="player-clock">0:30</p>
      </TimedStage>,
    );
    expect(pauseSpy).toHaveBeenCalledTimes(1);
  });

  it('con holding={true} y hold_at_s fija currentTime = 2.5 y pausa', () => {
    const base = videoOf('ex_press_banca')!;
    videoOverride.current = () => ({ ...base, hold_at_s: 2.5 });

    render(
      <TimedStage id="ex_press_banca" name="Press de banca" images={PHOTOS} part={0.5} holding paused={false}>
        <p class="player-clock">0:20</p>
      </TimedStage>,
    );
    const video = screen.getByLabelText('Video de Press de banca') as HTMLVideoElement;
    expect(video.currentTime).toBe(2.5);
    expect(pauseSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).not.toHaveBeenCalled();

    video.currentTime = 0;
    fireEvent(video, new Event('loadedmetadata'));
    expect(video.currentTime).toBe(2.5);
  });

  it('ante error en <video> cae al SVG manteniendo el cronómetro hijo', () => {
    const { container } = render(
      <TimedStage id="ex_press_banca" name="Press de banca" images={PHOTOS} part={0.5} holding={false} paused={false}>
        <p class="player-clock">0:25</p>
      </TimedStage>,
    );
    const video = screen.getByLabelText('Video de Press de banca');
    fireEvent(video, new Event('error'));

    expect(container.querySelector('video')).toBeNull();
    expect(screen.getByRole('img', { name: 'Animación de Press de banca' })).toBeTruthy();
    expect(screen.getByText('0:25')).toBeTruthy();
  });
});
