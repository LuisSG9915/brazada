import 'fake-indexeddb/auto';
import { it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/preact';
import { MoodSupportCard } from '../../src/web/components/MoodSupportCard';
import { RestCard } from '../../src/web/components/RestCard';
import { localDb } from '../../src/web/db/local';
import { addDays } from '../../src/shared/dates';
import { todayLocal } from '../../src/web/today';
import { CRISIS_RESOURCES_LINE } from '../../src/shared/crisis';

beforeEach(async () => {
  await localDb.table('wellness').clear();
});

it('ánimo bajo sostenido: ofrece el SOS de 90 s y conserva los recursos de apoyo', async () => {
  const today = todayLocal();
  for (let i = 0; i < 6; i++) {
    const d = addDays(today, -i);
    await localDb.table('wellness').put({ id: d, local_date: d, mood: 2 });
  }
  render(<MoodSupportCard />);
  const link = await screen.findByRole('link', { name: 'Respirar 90 segundos' });
  expect(link.getAttribute('href')).toBe('/respiracion?p=suspiro&t=sos&m=1.5&go=1');
  expect(screen.getByText(CRISIS_RESOURCES_LINE)).toBeTruthy(); // el SOS no reemplaza el apoyo
});

it('energía baja: el enlace de respiración lleva el protocolo suave, sin arranque automático', () => {
  render(
    <RestCard
      wellness={null}
      night={null}
      detail={false}
      suffix=""
      askCheckin={false}
      energy={{ hasData: true, score: 20, level: 'baja', notes: [], baseInsuficiente: false } as never}
    />,
  );
  const href = screen.getByRole('link', { name: 'Probar un ejercicio de respiración' }).getAttribute('href');
  expect(href).toBe('/respiracion?p=suave&t=manual&m=3');
});
