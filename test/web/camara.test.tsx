import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

vi.mock('../../src/web/image', () => ({
  compressMealPhoto: vi.fn(async () => 'data:image/webp;base64,AAAA'),
}));

import { Camara } from '../../src/web/components/Camara';
import { setDetectorForTests } from '../../src/web/barcode';

const stop = vi.fn();
const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream;

function mockCamera(impl: () => Promise<MediaStream>) {
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn(impl) } });
}

/** Detector falso que devuelve los valores en orden y luego repite el último. */
function fakeDetector(values: string[]) {
  let i = 0;
  const detect = vi.fn(async () => {
    const v = values[Math.min(i++, values.length - 1)];
    return v ? [{ rawValue: v }] : [];
  });
  setDetectorForTests({ detect });
  return detect;
}

beforeEach(() => {
  stop.mockClear();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { configurable: true, get: () => 4 });
});
afterEach(() => {
  setDetectorForTests(null);
  vi.restoreAllMocks();
});

it('scan: dos lecturas iguales seguidas llaman onCode una sola vez', async () => {
  mockCamera(async () => stream);
  fakeDetector(['7501000111206']);
  const onCode = vi.fn();
  render(<Camara mode="scan" onCode={onCode} onClose={vi.fn()} />);
  await waitFor(() => expect(onCode).toHaveBeenCalledWith('7501000111206'));
  await new Promise((r) => setTimeout(r, 500));
  expect(onCode).toHaveBeenCalledTimes(1);
});

it('scan: una lectura aislada no dispara', async () => {
  mockCamera(async () => stream);
  const detect = fakeDetector(['7501000111206', '', '96385074', '']);
  const onCode = vi.fn();
  render(<Camara mode="scan" onCode={onCode} onClose={vi.fn()} />);
  await waitFor(() => expect(detect.mock.calls.length).toBeGreaterThanOrEqual(5), { timeout: 2000 });
  expect(onCode).not.toHaveBeenCalled();
});

it('scan: ignora códigos con verificador inválido', async () => {
  mockCamera(async () => stream);
  const detect = fakeDetector(['7501000111207']);
  const onCode = vi.fn();
  render(<Camara mode="scan" onCode={onCode} onClose={vi.fn()} />);
  await waitFor(() => expect(detect.mock.calls.length).toBeGreaterThanOrEqual(3), { timeout: 2000 });
  expect(onCode).not.toHaveBeenCalled();
});

it('permiso negado en scan: permite escribir el código a mano', async () => {
  mockCamera(async () => {
    throw new DOMException('no', 'NotAllowedError');
  });
  const onCode = vi.fn();
  render(<Camara mode="scan" onCode={onCode} onClose={vi.fn()} />);
  const input = await screen.findByLabelText('Código de barras');
  fireEvent.input(input, { target: { value: '7501000111207' } });
  fireEvent.click(screen.getByText('Usar código'));
  expect(onCode).not.toHaveBeenCalled();
  fireEvent.input(input, { target: { value: '7501000111206' } });
  fireEvent.click(screen.getByText('Usar código'));
  expect(onCode).toHaveBeenCalledWith('7501000111206');
});

it('permiso negado en photo: muestra selector de archivo y elegir llama onPhoto', async () => {
  mockCamera(async () => {
    throw new DOMException('no', 'NotAllowedError');
  });
  const onPhoto = vi.fn();
  render(<Camara mode="photo" onPhoto={onPhoto} onClose={vi.fn()} />);
  await waitFor(() => expect(document.body.querySelector('input[type=file]')).not.toBeNull());
  const input = document.body.querySelector('input[type=file]') as HTMLInputElement;
  const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
  Object.defineProperty(input, 'files', { value: [file] });
  fireEvent.change(input);
  await waitFor(() => expect(onPhoto).toHaveBeenCalledWith('data:image/webp;base64,AAAA'));
});

it('cerrar detiene la cámara y llama onClose', async () => {
  mockCamera(async () => stream);
  fakeDetector(['']);
  const onClose = vi.fn();
  render(<Camara mode="scan" onCode={vi.fn()} onClose={onClose} />);
  await waitFor(() => expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 0));
  fireEvent.click(screen.getByText('Cerrar'));
  expect(stop).toHaveBeenCalled();
  expect(onClose).toHaveBeenCalled();
});

it('se monta en document.body (portal), no dentro del contenedor', () => {
  mockCamera(async () => stream);
  const { container } = render(
    <div class="tab-panel">
      <Camara mode="scan" onCode={vi.fn()} onClose={vi.fn()} />
    </div>,
  );
  const dialog = screen.getByRole('dialog');
  expect(dialog.parentElement).toBe(document.body);
  expect(container.contains(dialog)).toBe(false);
});

it('si play() falla muestra el respaldo y apaga la cámara', async () => {
  const ownStop = vi.fn();
  mockCamera(async () => ({ getTracks: () => [{ stop: ownStop }] }) as unknown as MediaStream);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValue(new Error('x'));
  render(<Camara mode="scan" onCode={vi.fn()} onClose={vi.fn()} />);
  expect(await screen.findByLabelText('Código de barras')).toBeTruthy();
  expect(ownStop).toHaveBeenCalled();
});

it('expone aria-modal="true" y cierra con Escape deteniendo la cámara', async () => {
  mockCamera(async () => stream);
  fakeDetector(['']);
  const onClose = vi.fn();
  render(<Camara mode="scan" onCode={vi.fn()} onClose={onClose} />);
  const dialog = screen.getByRole('dialog');
  expect(dialog.getAttribute('aria-modal')).toBe('true');
  await waitFor(() => expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 0));
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(stop).toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('photo: si videoWidth es 0 muestra aviso en vez de fallar en silencio', async () => {
  mockCamera(async () => stream);
  const onPhoto = vi.fn();
  render(<Camara mode="photo" onPhoto={onPhoto} onClose={vi.fn()} />);
  await waitFor(() => expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled());
  fireEvent.click(screen.getByRole('button', { name: 'Tomar foto' }));
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(onPhoto).not.toHaveBeenCalled();
});
