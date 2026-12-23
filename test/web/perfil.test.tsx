import 'fake-indexeddb/auto';
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/preact';

const save = vi.fn(async () => {});
const apiFetch = vi.fn(async () => new Response(null, { status: 204 }));
const apiJson = vi.fn();
vi.mock('../../src/web/api', () => ({ apiFetch: (...a: any[]) => (apiFetch as any)(...a), apiJson: (...a: any[]) => (apiJson as any)(...a) }));
vi.mock('../../src/web/db/local', async (orig) => ({ ...(await orig<any>()), save: (...a: any[]) => (save as any)(...a) }));
vi.mock('../../src/web/db/sync', () => ({ syncNow: vi.fn(async () => ({ sent: 0, received: 0 })) }));

import { Perfil } from '../../src/web/screens/Perfil';
import { localDb } from '../../src/web/db/local';
import { setDetailMode } from '../../src/web/detail-mode';

beforeEach(() => {
  setDetailMode(false);
  save.mockClear();
  apiFetch.mockClear();
  apiJson.mockReset();
});

it('guarda perfil con diámetro de plato y, si se captura, el peso', async () => {
  render(<Perfil />);
  fireEvent.click(screen.getByLabelText('Hombre'));
  fireEvent.input(screen.getByLabelText('Fecha de nacimiento'), { target: { value: '1991-03-02' } });
  fireEvent.input(screen.getByLabelText('Estatura (cm)'), { target: { value: '178' } });
  fireEvent.input(screen.getByLabelText('Peso de hoy (kg)'), { target: { value: '80.5' } });
  fireEvent.input(screen.getByLabelText(/Diámetro de tu plato/), { target: { value: '26' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar perfil' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('profile', expect.objectContaining({
    sex: 'M', birth_date: '1991-03-02', height_cm: 178, goal: 'mantener', protein_g_per_kg: 1.8, pool_length_m: 25, plate_diameter_cm: 26,
  })));
  expect(save).toHaveBeenCalledWith('body_metric', expect.objectContaining({ weight_kg: 80.5, id: expect.any(String) }));
});

it('guarda contexto clínico y embarazo bloquea objetivos de déficit', async () => {
  render(<Perfil />);
  fireEvent.click(screen.getByRole('button', { name: 'Leche' }));
  fireEvent.click(screen.getByRole('button', { name: 'Embarazo' }));
  fireEvent.input(screen.getByLabelText('Medicamentos que tomas (opcional)'), { target: { value: 'Ácido fólico' } });
  const goal = screen.getByLabelText('Objetivo') as unknown as HTMLSelectElement;
  expect([...goal.options].map((o) => o.value)).not.toContain('perder');
  expect(screen.getByText(/En embarazo o lactancia no calculamos metas para bajar de peso/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Guardar perfil' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('profile', expect.objectContaining({
    allergies: '["leche"]', conditions: '["embarazo"]', medications: 'Ácido fólico',
  })));
});

it('ofrece exportar tus datos', async () => {
  render(<Perfil />);
  expect(await screen.findByText('Tus datos')).toBeTruthy();
});

it('proteína fuera de 1.6–2.2 no se guarda', async () => {
  render(<Perfil />);
  fireEvent.input(screen.getByLabelText('Proteína (g por kg)'), { target: { value: '3' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar perfil' }));
  expect(await screen.findByText('La proteína va de 1.6 a 2.2 g por kg.')).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
});

it('diámetro de plato fuera de 10–45 cm no se guarda', async () => {
  render(<Perfil />);
  fireEvent.input(screen.getByLabelText(/Diámetro de tu plato/), { target: { value: '5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar perfil' }));
  expect(await screen.findByText('El diámetro del plato va de 10 a 45 cm.')).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
});

it('cerrar sesión llama POST /api/auth/logout con JSON, limpia Dexie y redirige', async () => {
  await localDb.table('meal').put({ id: 'm_tmp', local_date: '2026-12-09' });
  const onLogout = vi.fn();
  render(<Perfil onLogout={onLogout} />);
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
  await waitFor(() => expect(onLogout).toHaveBeenCalled());
  expect(apiFetch).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST', body: '{}' });
  expect(await localDb.table('meal').count()).toBe(0);
});

it('cerrar sesión con cambios sin subir avisa antes de borrarlos', async () => {
  await localDb.outbox.add({ id: 'm1', entity: 'meal', op: 'upsert', data: {}, updated_at: '2026-12-09T10:00:00Z' });
  const onLogout = vi.fn();
  render(<Perfil onLogout={onLogout} />);
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
  expect(await screen.findByText(/1 cambio que no ha subido/)).toBeTruthy();
  expect(onLogout).not.toHaveBeenCalled();
  expect(await localDb.outbox.count()).toBe(1);
  fireEvent.click(screen.getByRole('button', { name: /perder el cambio/ }));
  await waitFor(() => expect(onLogout).toHaveBeenCalled());
});

it('permite activar recordatorios de comidas y guardar horarios personalizados', async () => {
  apiJson.mockImplementation(async (path: string) => {
    if (path === '/api/push/settings') {
      return {
        configured: true,
        vapidPublicKey: 'BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        subscribed: false,
        subscriptions: 0,
        reminders: { enabled: true, desayuno_time: '11:00', comida_time: '16:00', cena_time: '21:30' },
      };
    }
    return { ok: true };
  });

  const fakeSub = {
    endpoint: 'https://push.example/phone1',
    toJSON: () => ({ endpoint: 'https://push.example/phone1', keys: { p256dh: 'p256dh_key_value', auth: 'auth_key_value' } }),
    unsubscribe: vi.fn(async () => true),
  };
  const pushManager = {
    getSubscription: vi.fn(async () => null),
    subscribe: vi.fn(async () => fakeSub),
  };
  Object.defineProperty(window, 'Notification', {
    configurable: true,
    value: { requestPermission: vi.fn(async () => 'granted') },
  });
  Object.defineProperty(window, 'PushManager', { configurable: true, value: function PushManager() {} });
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve({ pushManager }) },
  });

  render(<Perfil />);
  const enableBtn = await screen.findByRole('button', { name: 'Activar recordatorios en este teléfono' });
  fireEvent.click(enableBtn);

  await waitFor(() =>
    expect(apiJson).toHaveBeenCalledWith('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({
        endpoint: 'https://push.example/phone1',
        keys: { p256dh: 'p256dh_key_value', auth: 'auth_key_value' },
      }),
    }),
  );

  const desayunoInput = (await screen.findByLabelText('Hora recordatorio desayuno')) as HTMLInputElement;
  fireEvent.input(desayunoInput, { target: { value: '10:30' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar horarios' }));

  await waitFor(() =>
    expect(apiJson).toHaveBeenCalledWith('/api/push/reminders', {
      method: 'POST',
      body: JSON.stringify({
        enabled: true,
        desayuno_time: '10:30',
        comida_time: '16:00',
        cena_time: '21:30',
        entreno_time: null,
      }),
    }),
  );
});

it('muestra el enlace Revisar alimentos solo si es revisor', async () => {
  apiJson.mockImplementation(async (path: string) => (path === '/api/me' ? { userId: 'u', email: 'a@b.c', tz: 'America/Mexico_City', is_reviewer: true } : undefined));
  const { unmount } = render(<Perfil />);
  const link = await screen.findByRole('link', { name: 'Revisar alimentos' });
  expect(link.getAttribute('href')).toBe('/revisar');
  unmount();
  apiJson.mockImplementation(async (path: string) => (path === '/api/me' ? { userId: 'u', email: 'a@b.c', tz: 'x', is_reviewer: false } : undefined));
  render(<Perfil />);
  await waitFor(() => expect(apiJson).toHaveBeenCalledWith('/api/me'));
  expect(screen.queryByRole('link', { name: 'Revisar alimentos' })).toBeNull();
});

it('en Modo Detalle muestra Calibración de porciones y permite restablecer un alimento', async () => {
  setDetailMode(true);
  apiJson.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path === '/api/meals/calibration') {
      return {
        min_samples: 5,
        items: [
          { food_id: 'usda_2707823', name_es: 'Tortilla de maíz', factor: 0.85, samples: 7, active: true },
          { food_id: 'usda_171287', name_es: 'Huevo cocido', factor: 1.15, samples: 3, active: false },
        ],
      };
    }
    if (path === '/api/meals/calibration/usda_2707823' && init?.method === 'DELETE') {
      return { ok: true, food_id: 'usda_2707823' };
    }
    if (path === '/api/integrations/ingest-token') return { configured: false };
    return undefined;
  });

  render(<Perfil />);
  const section = await screen.findByLabelText('Calibración de porciones');
  expect(section).toBeTruthy();
  expect(await screen.findByText('Tortilla de maíz')).toBeTruthy();
  expect(screen.getByText('×0.85')).toBeTruthy();
  expect(screen.getByText(/7 muestras/)).toBeTruthy();
  expect(screen.getByText('Huevo cocido')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Restablecer Tortilla de maíz' }));
  await waitFor(() =>
    expect(apiJson).toHaveBeenCalledWith('/api/meals/calibration/usda_2707823', { method: 'DELETE' }),
  );
  await waitFor(() => expect(screen.queryByText('Tortilla de maíz')).toBeNull());
  expect(screen.getByText('Huevo cocido')).toBeTruthy();
});

it('en Modo Detalle muestra la Precisión de la IA', async () => {
  setDetailMode(true);
  apiJson.mockImplementation(async (path: string) => {
    if (path === '/api/meals/calibration') return { min_samples: 5, items: [] };
    if (path === '/api/meals/accuracy') {
      return {
        totalItems: 12, unchanged: 4, excluded: 1, correctedSamples: 7,
        groups: [
          { source: 'foto', bucket: 'alta', n: 5, medianAbs: 0.2, p90Abs: 0.42, medianSigned: 0.15, configuredMargin: 0.35, suggestedMargin: 0.45, enough: true },
          { source: 'texto', bucket: 'baja', n: 2, medianAbs: 0.3, p90Abs: 0.35, medianSigned: -0.1, configuredMargin: 0.5, suggestedMargin: null, enough: false },
        ],
        misidentified: { total: 10, changed: 2, rate: 0.2 },
      };
    }
    if (path === '/api/integrations/ingest-token') return { configured: false };
    return undefined;
  });
  render(<Perfil />);
  const section = await screen.findByLabelText('Precisión de la IA');
  expect(await screen.findByText(/7 correcciones analizadas de 12/)).toBeTruthy();
  expect(section.textContent).toMatch(/error mediano 20 %/);
  expect(section.textContent).toMatch(/sugerido 45 %/);
  expect(section.textContent).toMatch(/muestras insuficientes/);
  expect(section.textContent).toMatch(/Platillos mal identificados: 2 de 10 \(20 %\)/);
});

it('sin Modo Detalle oculta la sección de Calibración de porciones', () => {
  setDetailMode(false);
  render(<Perfil />);
  expect(screen.queryByLabelText('Calibración de porciones')).toBeNull();
});

it('muestra la atribución de la voz', () => {
  render(<Perfil />);
  expect(screen.getByText('Powered by KittenML').getAttribute('href')).toBe('/voz/LICENSE.md');
});
