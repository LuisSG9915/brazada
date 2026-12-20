import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { manifest } from '../../src/web/pwa-manifest';
import { todayLocal } from '../../src/web/today';

const addWater = vi.fn(async (date: string, ml = 250) => ({
  id: 'w1',
  ml,
  logged_at: '2026-12-10T12:00:00Z',
  local_date: date,
}));
const syncNow = vi.fn(async () => ({ sent: 0, received: 0 }));

vi.mock('../../src/web/water', () => ({
  WATER_EVENT: 'brazada:water',
  addWater: (date: string, ml?: number) => addWater(date, ml),
}));

vi.mock('../../src/web/db/sync', () => ({
  AUTH_EXPIRED_EVENT: 'brazada:auth-expired',
  startAutoSync: vi.fn(),
  stopAutoSync: vi.fn(),
  syncNow: () => syncNow(),
}));

import { NextStepCard } from '../../src/web/components/NextStepCard';
import { App } from '../../src/web/app';

beforeEach(() => {
  addWater.mockClear();
  syncNow.mockClear();
  window.history.replaceState(null, '', '/');
});

describe('NextStepCard post-workout actions', () => {
  it('convierte fueling_tip en acciones de 1 toque (+500 ml y Registrar post-entreno)', async () => {
    render(
      <NextStepCard
        step={{ kind: 'listo' }}
        fuelingTip="Post-entreno: repón 25–35 g de proteína y agua."
      />,
    );

    expect(screen.getByText(/Post-entreno: repón/)).toBeTruthy();

    const waterBtn = screen.getByRole('button', { name: '+500 ml' });
    fireEvent.click(waterBtn);
    await waitFor(() => expect(addWater).toHaveBeenCalledWith(todayLocal(), 500));
    await waitFor(() => expect(screen.getByRole('button', { name: '+500 ml ✓' })).toBeTruthy());

    const postLink = screen.getByRole('link', { name: 'Registrar post-entreno' });
    expect(postLink.getAttribute('href')).toBe('/comida?slot=post_entreno');
  });

  it('no muestra fueling_tip ni acciones cuando falta completar el perfil', () => {
    render(
      <NextStepCard
        step={{ kind: 'perfil' }}
        fuelingTip="Post-entreno: repón agua."
      />,
    );
    expect(screen.queryByRole('button', { name: '+500 ml' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Registrar post-entreno' })).toBeNull();
  });
});

describe('PWA manifest shortcuts', () => {
  it('declara los 4 accesos directos esperados', () => {
    expect(manifest.shortcuts.map((s) => ({ name: s.name, url: s.url }))).toEqual([
      { name: '+250 ml agua', url: '/?quick=water' },
      { name: 'Dictar entreno o agua', url: '/?quick=voice' },
      { name: 'Modo piscina', url: '/entreno/piscina' },
      { name: 'Nueva comida', url: '/comida' },
    ]);
  });
});

describe('App quick query actions', () => {
  it('?quick=water registra +250 ml y limpia el query param sin romper la ruta', async () => {
    window.history.replaceState(null, '', '/?quick=water');
    render(<App />);
    await waitFor(() => expect(addWater).toHaveBeenCalledWith(todayLocal(), 250));
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(await screen.findByText('+250 ml de agua')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Deshacer' })).toBeTruthy();
  });

  it('?quick=voice abre el diálogo de Dictar entreno o agua y limpia el query param', async () => {
    window.history.replaceState(null, '', '/?quick=voice');
    render(<App />);
    expect(await screen.findByRole('dialog', { name: 'Dictar entreno o agua' })).toBeTruthy();
    await waitFor(() => expect(window.location.search).toBe(''));
  });
});
