import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

// Señal lenta: la sincronización nunca termina.
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(() => new Promise(() => {})) }));

import { MoodPicker } from '../../src/web/components/MoodPicker';
import { localDb } from '../../src/web/db/local';

const D = '2026-12-18';
const row = () => localDb.table('wellness').get(D);
beforeEach(async () => {
  await Promise.all(localDb.tables.map((t) => t.clear()));
});

it('la nota escrita mientras sincroniza el ánimo se guarda', async () => {
  render(<MoodPicker date={D} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Bien' }));
  await waitFor(async () => expect((await row())?.mood).toBe(4));
  const note = await screen.findByLabelText('Nota (opcional)');
  fireEvent.input(note, { target: { value: 'buen día' } });
  fireEvent.blur(note);
  await waitFor(async () => expect(await row()).toMatchObject({ mood: 4, mood_note: 'buen día' }));
});

it('salir de la nota tocando otro ánimo guarda los dos cambios', async () => {
  await localDb.table('wellness').put({ id: D, local_date: D, mood: 2, mood_note: '' });
  render(<MoodPicker date={D} />);
  const note = await screen.findByLabelText('Nota (opcional)');
  fireEvent.input(note, { target: { value: 'mejoró' } });
  fireEvent.blur(note);
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Muy bien' }));
  await waitFor(async () => expect(await row()).toMatchObject({ mood: 5, mood_note: 'mejoró' }));
});
