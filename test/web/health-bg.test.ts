import { beforeEach, describe, expect, it, vi } from 'vitest';

const { plugin, state } = vi.hoisted(() => ({
  plugin: {
    status: vi.fn(),
    requestBackground: vi.fn(),
    enable: vi.fn(async () => undefined),
    disable: vi.fn(async () => undefined),
    runNow: vi.fn(async () => undefined),
  },
  state: { native: true },
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => state.native, getPlatform: () => 'android' },
  registerPlugin: () => plugin,
}));

import { disableHcBackground, enableHcBackground, rearmHcBackground } from '../../src/web/health-bg';

beforeEach(() => {
  vi.clearAllMocks();
  state.native = true;
});

describe('sync de Health Connect en segundo plano (puente web)', () => {
  it('pide el permiso y solo entonces programa el trabajo', async () => {
    plugin.requestBackground.mockResolvedValueOnce({ granted: true });
    expect(await enableHcBackground('America/Mexico_City')).toEqual({ ok: true });
    expect(plugin.enable).toHaveBeenCalledWith({ tz: 'America/Mexico_City', origin: window.location.origin });
  });
  it('sin permiso no programa nada y devuelve el motivo', async () => {
    plugin.requestBackground.mockResolvedValueOnce({ granted: false, reason: 'no_disponible' });
    expect(await enableHcBackground('America/Mexico_City')).toEqual({ ok: false, reason: 'no_disponible' });
    expect(plugin.enable).not.toHaveBeenCalled();
  });
  it('al abrir la app rearma solo si la persona ya lo activó y hay permiso, sin diálogos', async () => {
    plugin.status.mockResolvedValueOnce({ enabled: true, granted: true });
    await rearmHcBackground('America/Mexico_City');
    expect(plugin.enable).toHaveBeenCalledTimes(1);
    plugin.status.mockResolvedValueOnce({ enabled: false, granted: true });
    await rearmHcBackground('America/Mexico_City');
    plugin.status.mockResolvedValueOnce({ enabled: true, granted: false });
    await rearmHcBackground('America/Mexico_City');
    expect(plugin.enable).toHaveBeenCalledTimes(1);
    expect(plugin.requestBackground).not.toHaveBeenCalled();
  });
  it('fuera de la app Android todo es no-op', async () => {
    state.native = false;
    expect(await enableHcBackground('America/Mexico_City')).toEqual({ ok: false, reason: 'no_android' });
    await disableHcBackground();
    expect(plugin.disable).not.toHaveBeenCalled();
  });
  it('disable cancela el trabajo', async () => {
    await disableHcBackground();
    expect(plugin.disable).toHaveBeenCalled();
  });
});
