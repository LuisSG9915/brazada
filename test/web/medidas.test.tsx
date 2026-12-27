import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));
vi.mock('../../src/web/consent-gate', () => ({
  isMinorProfile: vi.fn(async () => false),
  needsConsent: vi.fn(async () => false),
}));

vi.mock('../../src/web/api', () => ({
  apiFetch: vi.fn(),
  apiJson: vi.fn(async () => {
    throw new Error('sin red');
  }),
}));

import { localDb } from '../../src/web/db/local';
import { Medidas } from '../../src/web/screens/Medidas';

beforeEach(async () => {
  localStorage.clear();
  await localDb.table('body_metric').clear();
  await localDb.outbox.clear();
});

describe('Medidas', () => {
  it('guarda solo las medidas escritas en un registro y muestra el cambio contra la anterior', async () => {
    await localDb.table('body_metric').put({ id: 'b0', local_date: '2026-11-01', waist_cm: 90, updated_at: 'x' });
    render(<Medidas />);
    fireEvent.input(await screen.findByLabelText('Cintura (cm)'), { target: { value: '88.5' } });
    fireEvent.input(screen.getByLabelText('Brazo (cm)'), { target: { value: '31' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await screen.findByText('Guardado.');
    const rows = (await localDb.table('body_metric').toArray()).filter((r) => r.id !== 'b0');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ waist_cm: 88.5, arm_cm: 31, source: 'manual' });
    expect(rows[0]).not.toHaveProperty('hip_cm');
    expect(await screen.findByText(/-1.5 cm desde la anterior/)).toBeTruthy();
  });

  it('valida rangos y exige al menos una medida', async () => {
    render(<Medidas />);
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/al menos una/);
    fireEvent.input(screen.getByLabelText('Muslo (cm)'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Muslo/));
    expect(await localDb.table('body_metric').count()).toBe(0);
  });

  it('en modo suave está oculta y no hay formulario', async () => {
    localStorage.setItem('brazada.gentle_mode', '1');
    render(<Medidas />);
    await screen.findByText(/oculta mientras uses el modo suave/);
    expect(screen.queryByLabelText('Cintura (cm)')).toBeNull();
  });
});
