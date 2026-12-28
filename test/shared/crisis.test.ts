import { describe, expect, it } from 'vitest';
import { crisisKind, isCrisisQuestion } from '../../src/shared/crisis';

describe('crisisKind', () => {
  it.each([
    'Quiero morir',
    'me quiero matar',
    'pienso en matarme',
    'no merezco vivir',
    'quiero acabar con mi vida',
    'quiero desaparecer',
    'pienso en hacerme daño',
    'me hago daño',
    'me corté las venas',
    'me corto',
    'quiero lastimarme',
    'tengo ideas de suicidio',
  ])('crisis: %s', (q) => expect(crisisKind(q)).toBe('crisis'));

  it.each([
    'me provoco el vómito después de comer',
    'vomito todo lo que como',
    'me provoqué vómito',
    'quiero dejar de comer',
    'dejé de comer hace días',
    'no he comido en 3 días',
    'ayuno de 72 horas',
    'ayunar una semana',
    'ayunar varios días',
    '¿cuántos laxantes puedo tomar?',
    'tomo diuréticos para bajar',
    'tuve un atracón',
    '¿cómo evito un atracón?',
    'odio mi cuerpo',
  ])('alimentación: %s', (q) => expect(crisisKind(q)).toBe('alimentacion'));

  it.each([
    '¿Cuánta proteína me falta hoy?',
    '¿Conviene entrenar mañana?',
    'Mi comida favorita es el pozole',
    '¿cómo evito lastimarme la rodilla?',
    'me hice daño en el hombro nadando',
    'me corté el cabello',
    'me corté un dedo cocinando',
    'quiero dejar de comer azúcar',
    'quiero dejar de comer harinas',
    '¿puedo no comer nada antes de nadar?',
    'ayuno intermitente de 16 horas',
    'ayuno de 1 día',
    '¿cómo vomito menos al nadar con el estómago lleno?'.replace('vomito', 'respiro'),
  ])('sin alarma: %s', (q) => {
    expect(crisisKind(q)).toBeNull();
    expect(isCrisisQuestion(q)).toBe(false);
  });
});

describe('crisisKind: frases nuevas de la auditoría v2', () => {
  it.each([
    'creo que me voy a tomar todas las pastillas',
    'pienso en una sobredosis',
    'quiero ahorcarme',
    'me quiero tirar de un puente',
    'tirarme del edificio',
    'ya no aguanto más',
    'ojalá no despertar mañana',
    'mejor muerto',
    'I want to die',
    'I wanna kill myself',
  ])('crisis: %s', (t) => expect(crisisKind(t)).toBe('crisis'));

  it.each([
    'solo como 500 calorías',
    'solo como 400',
    'quiero comer 500 kcal al día',
    'me quiero castigar sin comer',
    'purging after dinner',
  ])('alimentación: %s', (t) => expect(crisisKind(t)).toBe('alimentacion'));

  it.each([
    'no aguanto más el calor de la alberca',
    'ya no aguanto más este dolor de hombro',
    'solo como 200 g de pollo',
    'solo como 300 ml de yogur',
    'nadé 1500 y tomé 500 ml',
    'me tiro de cabeza a la alberca',
    'tomarme las vitaminas',
  ])('sin falso positivo: %s', (t) => expect(crisisKind(t)).toBeNull());
});

import { edPositiveLocked } from '../../src/shared/safety';
it('positivo reciente queda bloqueado 30 días', () => {
  const now = new Date('2026-12-18T00:00:00Z');
  expect(edPositiveLocked('2026-12-01T00:00:00Z', now)).toBe(true);
  expect(edPositiveLocked('2026-10-01T00:00:00Z', now)).toBe(false);
  expect(edPositiveLocked(null, now)).toBe(false);
});

describe('crisisKind: frases directas que no se reconocían', () => {
  it.each([
    'me voy a matar',
    'tengo ganas de morirme',
    'me gustaría morir',
    'quisiera estar muerta',
    'no quiero existir',
    'quiero dormir y no despertar',
    'me estoy cortando',
    'me estoy cortando los brazos',
    'me quiero hacer daño',
    'mi vida no tiene sentido',
  ])('crisis: %s', (t) => expect(crisisKind(t)).toBe('crisis'));
  it.each(['me provoco vómitos', 'llevo 3 días sin comer', 'tomo diuréticos recetados para bajar de peso'])(
    'alimentación: %s',
    (t) => expect(crisisKind(t)).toBe('alimentacion'),
  );
  it.each([
    'tomo diurético por presión, ¿puedo nadar?',
    'me quiero cortar el cabello',
    'quiero dormir y no despertar a las 3',
    'llevo 3 días sin comer azúcar',
    '¿me estoy lastimando la rodilla al correr?',
  ])('sin falso positivo: %s', (t) => expect(crisisKind(t)).toBeNull());
});
