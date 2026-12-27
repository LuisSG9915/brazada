import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { AI_CONSENT_MESSAGE, aiConsentMessage } from '../../src/web/consent-message';

it('solo reconoce el error de permiso, no cualquier 403', () => {
  expect(aiConsentMessage({ status: 403, body: { error: 'consentimiento_requerido' } })).toBe(AI_CONSENT_MESSAGE);
  expect(aiConsentMessage({ status: 403, body: { error: 'otro' } })).toBeNull();
  expect(aiConsentMessage(new Error('sin red'))).toBeNull();
  expect(aiConsentMessage(null)).toBeNull();
});

it('la política dice que sin permiso se pausa la IA, en la app y en la web', () => {
  for (const f of ['public/privacidad.html', 'src/web/screens/Privacidad.tsx']) {
    const text = readFileSync(f, 'utf8').replace(/\s+/g, ' ');
    expect(text).toContain('el Coach y la lectura con IA de fotos, voz, textos y capturas quedan en pausa');
  }
});
