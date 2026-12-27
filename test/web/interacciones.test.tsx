// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/preact';
import { celebrationText, setCelebration, takeCelebration } from '../../src/web/celebrate';
import { weekKey, saveReflection, getReflection } from '../../src/web/week-notes';
import { recordAiFeedback, getAiFeedback } from '../../src/web/ai-feedback';
import { setSyncStatus } from '../../src/web/sync-status';
import { SyncStatus } from '../../src/web/components/SyncStatus';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setSyncStatus({ state: 'idle', pending: 0 });
});

describe('celebrate', () => {
  it('modo suave sin dígitos', () => {
    for (const k of ['meal', 'workout', 'water'] as const) expect(celebrationText(k, true)).not.toMatch(/\d/);
  });
  it('se lee una sola vez', () => {
    setCelebration('meal');
    expect(takeCelebration()).toBe('meal');
    expect(takeCelebration()).toBeNull();
  });
});

describe('week-notes', () => {
  it('weekKey: lunes', () => {
    expect(weekKey('2026-12-18')).toBe('2026-12-14');
    expect(weekKey('2026-12-20')).toBe('2026-12-14');
    expect(weekKey('2026-12-14')).toBe('2026-12-14');
  });
  it('reflexión persiste', () => {
    saveReflection('2026-12-18', { worked: 'caminar', change: 'dormir' });
    expect(getReflection('2026-12-18')).toEqual({ worked: 'caminar', change: 'dormir' });
  });
});

describe('ai-feedback', () => {
  it('guarda y topa en 100', () => {
    for (let i = 0; i < 105; i++) recordAiFeedback(`r${i}`, i % 2 === 0);
    expect(getAiFeedback('r0')).toBeNull();
    expect(getAiFeedback('r104')).toBe(true);
  });
});

describe('SyncStatus', () => {
  it('texto por estado', () => {
    render(<SyncStatus />);
    expect(screen.queryByRole('status')).toBeNull();
    setSyncStatus({ state: 'error' });
    return screen.findByText(/No se pudo sincronizar/);
  });
});
