// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/preact';
import { Jargon } from '../../src/web/components/Jargon';
import { ThemeCard } from '../../src/web/components/ThemeCard';
import { GLOSSARY } from '../../src/web/glossary';
import { applyTheme, getThemePref, setThemePref } from '../../src/web/theme';

beforeEach(() => { localStorage.clear(); delete document.documentElement.dataset.theme; });

describe('Jargon', () => {
  it('explica el término al tocarlo y se cierra al volver a tocar', () => {
    render(<Jargon term="VFC" />);
    const b = screen.getByRole('button', { name: 'VFC' });
    expect(b.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(b);
    expect(screen.getByRole('note').textContent).toBe(GLOSSARY.VFC);
    expect(b.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(b);
    expect(screen.queryByRole('note')).toBeNull();
  });
});

describe('tema', () => {
  it('por defecto es automático y sin matchMedia queda claro', () => {
    expect(getThemePref()).toBe('auto');
    applyTheme();
    expect(document.documentElement.dataset.theme).toBe('light');
  });
  it('oscuro se guarda, se aplica y automático lo borra', () => {
    setThemePref('dark');
    expect(localStorage.getItem('brazada.theme')).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    setThemePref('auto');
    expect(localStorage.getItem('brazada.theme')).toBeNull();
  });
  it('ThemeCard marca la opción elegida', () => {
    render(<ThemeCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Oscuro' }));
    expect(screen.getByRole('button', { name: 'Oscuro' }).getAttribute('aria-pressed')).toBe('true');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
