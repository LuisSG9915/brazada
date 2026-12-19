// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/preact';
import { celebrationText, setCelebration, takeCelebration } from '../../src/web/celebrate';
import { weekKey, addGoal, getGoals, saveReflection, getReflection } from '../../src/web/week-notes';
import { recordAiFeedback, getAiFeedback } from '../../src/web/ai-feedback';
import { setSyncStatus } from '../../src/web/sync-status';
import { WeekGoalsCard } from '../../src/web/components/WeekGoalsCard';
import { SyncStatus } from '../../src/web/components/SyncStatus';

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); setSyncStatus({ state: 'idle', pending: 0 }); });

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
  it('tope de 3 metas y sin repetidas', () => {
    expect(addGoal('k', 'a')).toBe(true);
    expect(addGoal('k', 'a')).toBe(false);
    addGoal('k', 'b'); addGoal('k', 'c');
    expect(addGoal('k', 'd')).toBe(false);
    expect(getGoals('k')).toHaveLength(3);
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

describe('WeekGoalsCard', () => {
  it('marcar persiste', () => {
    addGoal(weekKey('2026-12-18'), 'Caminar 3 veces');
    render(<WeekGoalsCard today="2026-12-18" />);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(getGoals(weekKey('2026-12-18'))[0]!.done).toBe(true);
    expect(screen.getByText(/1 de 1/)).toBeTruthy();
  });
  it('modo suave sin conteo', () => {
    localStorage.setItem('brazada.gentle_mode', '1');
    addGoal(weekKey('2026-12-18'), 'Caminar');
    render(<WeekGoalsCard today="2026-12-18" />);
    expect(screen.queryByText(/de 1 cumplidas/)).toBeNull();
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
