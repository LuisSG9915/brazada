import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { deviceTzChanged, reconcileTz } from '../../src/web/device-tz';

let device = 'America/Tijuana';
const fetchMock = vi.fn(
  async (_u: string, init: RequestInit) =>
    new Response(JSON.stringify({ tz: JSON.parse(String(init.body)).tz }), { status: 200 }),
);
const sent = () => fetchMock.mock.calls.map((c) => JSON.parse(String(c[1].body)));

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockClear();
  device = 'America/Tijuana';
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(
    () => ({ timeZone: device }) as Intl.ResolvedDateTimeFormatOptions,
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('cuenta sin confirmar: el dispositivo la confirma una sola vez', async () => {
  const me = { userId: 'u1', tz: 'America/Mexico_City', tz_updated_at: null };
  expect(await reconcileTz(me)).toBe('America/Tijuana');
  await reconcileTz({ ...me, tz: 'America/Tijuana', tz_updated_at: 'x' });
  expect(sent()).toEqual([{ tz: 'America/Tijuana', claim: true }]);
});

it('dispositivo nuevo en cuenta confirmada adopta la zona; si luego viaja, la cambia', async () => {
  const me = { userId: 'u1', tz: 'Europe/Madrid', tz_updated_at: 'x' };
  expect(await reconcileTz(me)).toBe('Europe/Madrid');
  expect(fetchMock).not.toHaveBeenCalled();
  device = 'Asia/Tokyo';
  expect(deviceTzChanged('u1')).toBe(true);
  expect(await reconcileTz(me)).toBe('Asia/Tokyo');
  expect(sent()).toEqual([{ tz: 'Asia/Tokyo', claim: false }]);
});

it('si el servidor falla usa la de la cuenta y reintenta en la siguiente apertura', async () => {
  const me = { userId: 'u1', tz: 'America/Mexico_City', tz_updated_at: null };
  fetchMock.mockResolvedValueOnce(new Response('', { status: 500 }));
  expect(await reconcileTz(me)).toBe('America/Mexico_City');
  expect(await reconcileTz(me)).toBe('America/Tijuana');
});
