import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/preact';
import { ExerciseImages } from '../../src/web/components/ExerciseImages';
import { ExerciseVideo } from '../../src/web/components/ExerciseVideo';
import { videoOf } from '../../src/shared/exercise-videos';

const PHOTOS = ['/a.jpg', '/b.jpg'];

let playSpy: ReturnType<typeof vi.spyOn>;
let pauseSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('prioriza video MP4 sobre SVG y fotos en ExerciseImages', () => {
  const { container, unmount } = render(<ExerciseImages id="ex_press_banca" name="Press de banca" images={PHOTOS} />);
  const video = screen.getByLabelText('Video de Press de banca') as HTMLVideoElement;
  expect(video.tagName).toBe('VIDEO');
  expect(video.muted).toBe(true);
  expect(video.loop).toBe(true);
  expect(video.playsInline).toBe(true);
  expect(video.getAttribute('poster')).toBe(PHOTOS[0]);
  expect(video.getAttribute('src')).toBe(videoOf('ex_press_banca')!.url);
  expect(container.querySelector('svg')).toBeNull();
  expect(playSpy).toHaveBeenCalledTimes(1);
  unmount();

  const anim = render(<ExerciseImages id="ex_plancha" name="Plancha" images={PHOTOS} />);
  expect(screen.getByRole('img', { name: 'Animación de Plancha' })).toBeTruthy();
  expect(anim.container.querySelector('video')).toBeNull();
  anim.unmount();

  const photos = render(<ExerciseImages id="sin_animacion" name="Ejercicio con fotos" images={PHOTOS} />);
  expect(photos.container.querySelectorAll('img')).toHaveLength(2);
  expect(photos.container.querySelector('video')).toBeNull();
  expect(photos.container.querySelector('svg')).toBeNull();
});

it('alterna velocidad lenta y pausa/reproducción con controles accesibles', () => {
  render(<ExerciseImages id="ex_press_banca" name="Press de banca" images={PHOTOS} />);
  const video = screen.getByLabelText('Video de Press de banca') as HTMLVideoElement;
  const slowBtn = screen.getByRole('button', { name: 'Lento: Press de banca' });

  expect(slowBtn.getAttribute('aria-pressed')).toBe('false');
  expect(video.playbackRate).toBe(1);

  fireEvent.click(slowBtn);
  expect(slowBtn.getAttribute('aria-pressed')).toBe('true');
  expect(video.playbackRate).toBe(0.5);

  fireEvent.click(slowBtn);
  expect(slowBtn.getAttribute('aria-pressed')).toBe('false');
  expect(video.playbackRate).toBe(1);

  playSpy.mockClear();
  pauseSpy.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Pausar movimiento de Press de banca' }));
  expect(pauseSpy).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('button', { name: 'Ver movimiento de Press de banca' }));
  expect(playSpy).toHaveBeenCalledTimes(1);
});

it('paused={true} pausa el video y oculta los botones', () => {
  const { rerender } = render(<ExerciseImages id="ex_press_banca" name="Press de banca" images={PHOTOS} paused />);
  expect(pauseSpy).toHaveBeenCalledTimes(1);
  expect(playSpy).not.toHaveBeenCalled();
  expect(screen.queryByRole('button')).toBeNull();

  rerender(<ExerciseImages id="ex_press_banca" name="Press de banca" images={PHOTOS} />);
  expect(playSpy).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Lento: Press de banca' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Pausar movimiento de Press de banca' })).toBeTruthy();
});

it('con prefers-reduced-motion: reduce empieza pausado hasta tocar Ver movimiento', () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  render(<ExerciseImages id="ex_press_banca" name="Press de banca" images={PHOTOS} />);
  expect(playSpy).not.toHaveBeenCalled();
  expect(pauseSpy).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('button', { name: 'Ver movimiento de Press de banca' }));
  expect(playSpy).toHaveBeenCalledTimes(1);
});

it('IntersectionObserver pausa fuera de pantalla y reanuda al volver', () => {
  let seen: (entries: { isIntersecting: boolean }[]) => void = () => undefined;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: typeof seen) {
        seen = cb;
      }
      observe() {}
      disconnect() {}
    },
  );

  render(<ExerciseImages id="ex_press_banca" name="Press de banca" images={PHOTOS} />);
  expect(playSpy).toHaveBeenCalledTimes(0);

  act(() => seen([{ isIntersecting: true }]));
  expect(playSpy).toHaveBeenCalledTimes(1);

  pauseSpy.mockClear();
  act(() => seen([{ isIntersecting: false }]));
  expect(pauseSpy).toHaveBeenCalledTimes(1);

  playSpy.mockClear();
  act(() => seen([{ isIntersecting: true }]));
  expect(playSpy).toHaveBeenCalledTimes(1);
});

it('holding={true} con hold_at_s fija currentTime, pausa y oculta los botones', () => {
  const videoMeta = { ...videoOf('ex_press_banca')!, hold_at_s: 2.5 };
  render(
    <ExerciseVideo video={videoMeta} name="Press de banca" poster={PHOTOS[0]} holding onError={() => undefined} />,
  );
  const video = screen.getByLabelText('Video de Press de banca') as HTMLVideoElement;
  expect(video.currentTime).toBe(2.5);
  expect(pauseSpy).toHaveBeenCalledTimes(1);
  expect(playSpy).not.toHaveBeenCalled();
  expect(screen.queryByRole('button')).toBeNull();
});

it('ante error en <video> cae automáticamente a ExerciseAnim y restablece al cambiar id', () => {
  const { container, rerender } = render(<ExerciseImages id="ex_press_banca" name="Press de banca" images={PHOTOS} />);
  const video = screen.getByLabelText('Video de Press de banca');
  fireEvent(video, new Event('error'));

  expect(container.querySelector('video')).toBeNull();
  expect(screen.getByRole('img', { name: 'Animación de Press de banca' })).toBeTruthy();

  rerender(<ExerciseImages id="ex_plancha" name="Plancha" images={PHOTOS} />);
  expect(screen.getByRole('img', { name: 'Animación de Plancha' })).toBeTruthy();

  rerender(<ExerciseImages id="ex_press_banca" name="Press de banca" images={PHOTOS} />);
  expect(screen.getByLabelText('Video de Press de banca')).toBeTruthy();
  expect(container.querySelector('svg')).toBeNull();
});

it('photosToggle ofrece Ver fotos y Ver video cuando hay fotos', () => {
  const { container, unmount } = render(
    <ExerciseImages id="ex_press_banca" name="Press de banca" images={PHOTOS} photosToggle />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Ver fotos' }));
  expect(container.querySelectorAll('img')).toHaveLength(2);
  expect(container.querySelector('video')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Ver video' }));
  expect(screen.getByLabelText('Video de Press de banca')).toBeTruthy();
  unmount();

  render(<ExerciseImages id="ex_press_banca" name="Press de banca" images={[]} photosToggle />);
  expect(screen.getByLabelText('Video de Press de banca')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Ver fotos' })).toBeNull();
});

it('si play() devuelve una promesa rechazada, no genera unhandledRejection y sincroniza el estado salvo AbortError', async () => {
  const rejections: unknown[] = [];
  const onRejection = (reason: unknown) => {
    rejections.push(reason);
  };
  process.on('unhandledRejection', onRejection);
  playSpy.mockImplementation(() =>
    Promise.reject(Object.assign(new Error('NotAllowedError'), { name: 'NotAllowedError' })),
  );

  try {
    const { unmount } = render(<ExerciseImages id="ex_press_banca" name="Press de banca" images={PHOTOS} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(rejections).toEqual([]);
    expect(screen.getByRole('button', { name: 'Ver movimiento de Press de banca' })).toBeTruthy();
    unmount();

    playSpy.mockImplementation(() => Promise.reject(Object.assign(new Error('AbortError'), { name: 'AbortError' })));
    render(<ExerciseImages id="ex_press_banca" name="Press de banca" images={PHOTOS} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(rejections).toEqual([]);
    expect(screen.getByRole('button', { name: 'Pausar movimiento de Press de banca' })).toBeTruthy();
  } finally {
    process.off('unhandledRejection', onRejection);
  }
});
