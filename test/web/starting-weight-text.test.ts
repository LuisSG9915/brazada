import { expect, it } from 'vitest';
import { startingWeight } from '../../src/web/starting-weight-text';

it('desde un registro propio no afirma «cada una» ni «total con barra»: no se sabe cómo lo anotó', () => {
  expect(startingWeight({ exercise_id: 'ex_curl_martillo', est_weight_kg: 30, est_from_log: true }, 'metric')!.text)
    .toBe('Empieza con ~30 kg · estimado. Si te sobran más de 4 repeticiones, sube.');
  expect(startingWeight({ exercise_id: 'ex_curl_martillo', est_weight_kg: 12 }, 'metric')!.text).toContain('~12 kg cada una');
});
it('libras: un registro de 10 lb sigue siendo 10 y una barra ligera no salta a 45', () => {
  expect(startingWeight({ exercise_id: 'ex_curl_martillo', est_weight_kg: 4.54, est_from_log: true }, 'imperial')!.input).toBe('10');
  expect(startingWeight({ exercise_id: 'ex_curl_biceps', est_weight_kg: 13.61, est_from_log: true }, 'imperial')!.input).toBe('30');
});
