import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { AI_CONSENT_MESSAGE, aiBlockedMessage } from '../../src/web/ai-blocked';

it('solo reconoce el error de permiso, no cualquier 403', () => {
  expect(aiBlockedMessage({ status: 403, body: { error: 'consentimiento_requerido' } })).toBe(AI_CONSENT_MESSAGE);
  expect(aiBlockedMessage({ status: 403, body: { error: 'otro' } })).toBeNull();
  expect(aiBlockedMessage(new Error('sin red'))).toBeNull();
  expect(aiBlockedMessage(null)).toBeNull();
});

it('la política dice que sin permiso se pausa la IA, en la app y en la web', () => {
  for (const f of ['public/privacidad.html', 'src/web/screens/Privacidad.tsx']) {
    const text = readFileSync(f, 'utf8').replace(/\s+/g, ' ');
    expect(text).toContain('el Coach y la lectura con IA de fotos, voz, textos y capturas quedan en pausa');
  }
});

it('con la IA en pausa por el tope lo dice y no culpa a la conexión', () => {
  expect(aiBlockedMessage({ status: 503, body: { error: 'ia_pausada' } })).toMatch(/IA está en pausa por hoy/);
});
