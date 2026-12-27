import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/preact';

const status = vi.fn();
vi.mock('../../src/web/health-bg', () => ({ hcBgStatus: () => status() }));

import { HcAlert } from '../../src/web/components/HcAlert';
import { markWeekReviewSeen, weekReviewDue } from '../../src/web/week-review-seen';

beforeEach(() => {
  localStorage.clear();
  status.mockReset();
});

describe('aviso de Health Connect en Hoy', () => {
  it('avisa si el sync está activado pero perdió el permiso', async () => {
    status.mockResolvedValue({ available: true, featureAvailable: true, enabled: true, granted: false });
    render(<HcAlert />);
    expect((await screen.findByRole('link', { name: 'Revisar' })).getAttribute('href')).toBe(
      '/perfil/salud#health-connect',
    );
  });
  it.each([
    null,
    { available: true, featureAvailable: true, enabled: false, granted: false },
    { available: true, featureAvailable: true, enabled: true, granted: true, needsReauth: true },
    { available: false, featureAvailable: false, enabled: true, granted: false },
  ])('no avisa con %o', async (s) => {
    status.mockResolvedValue(s);
    render(<HcAlert />);
    await waitFor(() => expect(status).toHaveBeenCalled());
    await Promise.resolve();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('tarjeta de revisión semanal', () => {
  // 2026-12-20 es domingo.
  it('solo domingo y lunes', () => {
    expect(['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'].map(weekReviewDue)).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });
  it('vista el domingo, no vuelve el lunes y sí la semana siguiente', () => {
    markWeekReviewSeen('2026-12-20');
    expect(weekReviewDue('2026-12-21')).toBe(false);
    expect(weekReviewDue('2026-12-27')).toBe(true);
  });
});

describe('revisión abierta a media semana', () => {
  it('no oculta la tarjeta del domingo', () => {
    markWeekReviewSeen('2026-12-16');
    expect(weekReviewDue('2026-12-20')).toBe(true);
  });
});

describe('theme-boot.js', () => {
  const run = () => new Function(readFileSync('public/theme-boot.js', 'utf8'))();
  beforeEach(() => {
    document.head.innerHTML = '<meta name="theme-color" content=""><meta name="color-scheme" content="">';
    delete document.documentElement.dataset.theme;
  });
  it('aplica el tema guardado con los mismos valores que theme.ts', async () => {
    const { applyTheme } = await import('../../src/web/theme');
    for (const pref of ['dark', 'light'] as const) {
      localStorage.setItem('brazada.theme', pref);
      run();
      const boot = [document.documentElement.dataset.theme, document.head.innerHTML];
      applyTheme();
      expect(boot).toEqual([document.documentElement.dataset.theme, document.head.innerHTML]);
      expect(boot[0]).toBe(pref);
    }
  });
});
