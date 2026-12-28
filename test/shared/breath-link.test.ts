import { expect, it } from 'vitest';
import { parseBreathLink } from '../../src/shared/breath/link';

it('lee un enlace completo', () => {
  expect(parseBreathLink('?p=478&t=night&m=3&go=1')).toEqual({
    patternId: '478',
    trigger: 'night',
    minutes: 3,
    autoGo: true,
  });
});

it('descarta valores desconocidos', () => {
  const none = { patternId: null, trigger: 'manual', minutes: null, autoGo: false };
  expect(parseBreathLink('')).toEqual(none);
  expect(parseBreathLink('?p=libre&t=x&m=7&go=1')).toEqual(none);
});

it('go=1 solo vale con SOS y noche', () => {
  expect(parseBreathLink('?p=suspiro&t=sos&go=1').autoGo).toBe(true);
  expect(parseBreathLink('?p=bajar&t=post_workout&go=1').autoGo).toBe(false);
  expect(parseBreathLink('?t=night&go=1').autoGo).toBe(false); // sin ritmo no hay qué iniciar
});

it.each(['rondas', 'apnea', 'kapalabhati', 'conectada'])('un enlace nunca abre la práctica intensa %s', (id) => {
  expect(parseBreathLink(`?p=${id}&t=sos&go=1`)).toMatchObject({ patternId: null, autoGo: false });
});
