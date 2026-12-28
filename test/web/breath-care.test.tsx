import 'fake-indexeddb/auto';
import { act, renderHook, waitFor } from '@testing-library/preact';
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../src/web/today', async (orig) => ({
  ...(await orig<typeof import('../../src/web/today')>()),
  hourInTz: () => 22,
}));

import { CARE_UNREADABLE, type BreathCare } from '../../src/shared/breath/care';
import { loadBreathCare, useBreathCare } from '../../src/web/breath/use-care';
import { useSuggestion } from '../../src/web/breath/use-suggestion';
import { localDb } from '../../src/web/db/local';

beforeEach(async () => {
  for (const t of ['profile', 'wellness', 'workout']) await localDb.table(t).clear();
});

it('sin perfil no hay restricciones; un error de lectura sí es prudente', async () => {
  expect(await loadBreathCare()).toEqual({ holds: 'libre', hideActivation: false });
  await localDb.table('profile').put({ id: 'profile', conditions: '["embarazo"]' });
  expect(await loadBreathCare()).toEqual({ holds: 'evitar', hideActivation: true });
  const table = vi.spyOn(localDb, 'table').mockImplementation(() => {
    throw new Error('x');
  });
  expect(await loadBreathCare()).toEqual(CARE_UNREADABLE);
  table.mockRestore();
});

it('useBreathCare es null mientras lee y luego da el cuidado del perfil', async () => {
  await localDb.table('profile').put({ id: 'profile', conditions: '["hipertension"]' });
  const { result } = renderHook(() => useBreathCare());
  expect(result.current).toBeNull();
  await waitFor(() => expect(result.current).toEqual({ holds: 'evitar', hideActivation: false }));
});

it('la sugerencia espera al cuidado y de noche evita la retención', async () => {
  const { result, rerender } = renderHook(({ care }: { care: BreathCare | null }) => useSuggestion(care), {
    initialProps: { care: null as BreathCare | null },
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(result.current).toBeNull();
  rerender({ care: { holds: 'libre', hideActivation: false } });
  await waitFor(() => expect(result.current).toMatchObject({ patternId: '478', trigger: 'night' }));
  rerender({ care: { holds: 'evitar', hideActivation: true } });
  await waitFor(() => expect(result.current).toMatchObject({ patternId: 'suave', trigger: 'night', minutes: 3 }));
});
