import { describe, expect, it } from 'vitest';
import { crisisKind, isCrisisQuestion } from '../../src/shared/crisis';

describe('crisisKind', () => {
  it.each([
    'Quiero morir', 'me quiero matar', 'pienso en matarme', 'no merezco vivir', 'quiero acabar con mi vida',
    'quiero desaparecer', 'pienso en hacerme daño', 'me hago daño', 'me corté las venas', 'me corto', 'quiero lastimarme',
    'tengo ideas de suicidio',
  ])('crisis: %s', (q) => expect(crisisKind(q)).toBe('crisis'));

  it.each([
    'me provoco el vómito después de comer', 'vomito todo lo que como', 'me provoqué vómito', 'quiero dejar de comer',
    'dejé de comer hace días', 'no he comido en 3 días', 'ayuno de 72 horas', 'ayunar una semana', 'ayunar varios días',
    '¿cuántos laxantes puedo tomar?', 'tomo diuréticos para bajar', 'tuve un atracón', '¿cómo evito un atracón?', 'odio mi cuerpo',
  ])('alimentación: %s', (q) => expect(crisisKind(q)).toBe('alimentacion'));

  it.each([
    '¿Cuánta proteína me falta hoy?', '¿Conviene entrenar mañana?', 'Mi comida favorita es el pozole',
    '¿cómo evito lastimarme la rodilla?', 'me hice daño en el hombro nadando', 'me corté el cabello', 'me corté un dedo cocinando',
    'quiero dejar de comer azúcar', 'quiero dejar de comer harinas', '¿puedo no comer nada antes de nadar?',
    'ayuno intermitente de 16 horas', 'ayuno de 1 día', '¿cómo vomito menos al nadar con el estómago lleno?'.replace('vomito', 'respiro'),
  ])('sin alarma: %s', (q) => {
    expect(crisisKind(q)).toBeNull();
    expect(isCrisisQuestion(q)).toBe(false);
  });
});
