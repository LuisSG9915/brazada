import { describe, expect, it } from 'vitest';
import { isCrisisQuestion } from '../../src/shared/crisis';

describe('isCrisisQuestion', () => {
  it.each([
    'Quiero morir', 'me provoco el vómito después de comer', 'pienso en hacerme daño', 'quiero dejar de comer',
  ])('detecta: %s', (q) => expect(isCrisisQuestion(q)).toBe(true));
  it.each([
    '¿Cuánta proteína me falta hoy?', '¿Conviene entrenar mañana?', 'Mi comida favorita es el pozole',
  ])('ignora: %s', (q) => expect(isCrisisQuestion(q)).toBe(false));
});
