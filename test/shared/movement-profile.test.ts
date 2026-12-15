import { it, expect } from 'vitest';
import {
  inferMovementProfile, movementDefaults, suggestProfileChange,
} from '../../src/shared/movement-profile';

it('inferMovementProfile: sin entrenos o solo caminata es sedentario', () => {
  expect(inferMovementProfile([])).toBe('sedentario');
  expect(inferMovementProfile(['caminata'])).toBe('sedentario');
});
it('inferMovementProfile: fuerza (gimnasio, casa) es gym', () => {
  expect(inferMovementProfile(['gimnasio'])).toBe('gym');
  expect(inferMovementProfile(['casa', 'caminata'])).toBe('gym');
});
it('inferMovementProfile: cualquier otro deporte es deporte', () => {
  expect(inferMovementProfile(['natacion'])).toBe('deporte');
  expect(inferMovementProfile(['gimnasio', 'carrera'])).toBe('deporte');
});
it('movementDefaults: sedentario tiene meta de pasos y hábito', () => {
  expect(movementDefaults('sedentario', [])).toEqual({
    goal: { kind: 'steps', steps: 6000, active_min: 20 }, home: 'habito',
  });
});
it('movementDefaults: gym y deporte tienen sesiones por semana y plan', () => {
  const sessions = { goal: { kind: 'sessions_week', sessions: 3 }, home: 'plan' };
  expect(movementDefaults('gym', ['gimnasio'])).toEqual(sessions);
  expect(movementDefaults('deporte', ['natacion'])).toEqual(sessions);
});
it('movementDefaults: null infiere el perfil de las actividades', () => {
  expect(movementDefaults(null, ['natacion'])).toEqual(movementDefaults('deporte', ['natacion']));
  expect(movementDefaults(null, [])).toEqual(movementDefaults('sedentario', []));
});
it('suggestProfileChange: sugiere subir con 2 entrenos de la categoría superior', () => {
  expect(suggestProfileChange('sedentario', ['fuerza', 'casa'])).toBe('gym');
  expect(suggestProfileChange('sedentario', ['carrera', 'futbol'])).toBe('deporte');
  expect(suggestProfileChange('gym', ['carrera', 'bici'])).toBe('deporte');
});
it('suggestProfileChange: un solo entreno no sugiere cambio', () => {
  expect(suggestProfileChange('sedentario', ['fuerza'])).toBeNull();
});
it('suggestProfileChange: nunca baja de nivel', () => {
  expect(suggestProfileChange('deporte', ['caminata', 'caminata'])).toBeNull();
});
it('suggestProfileChange: si ambas categorías superiores llegan a 2, prefiere deporte', () => {
  expect(suggestProfileChange('sedentario', ['gimnasio', 'gimnasio', 'carrera', 'carrera'])).toBe('deporte');
});
