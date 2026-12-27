import { expect, it } from 'vitest';
import { guideAt, planRest, replan, type RestRhythm } from '../../src/shared/breath/rest-guide';

const at = (sec: number, total: number, rhythm: RestRhythm = 'bajar') =>
  guideAt(planRest(rhythm, total * 1000), sec * 1000);

it('primero recupera el aire, luego guía y al final avisa', () => {
  expect(at(2, 60)).toMatchObject({ kind: 'settle' });
  expect(at(5, 60)).toMatchObject({ kind: 'breathe', phase: 'inhale', left: 3, level: 0 });
  expect(at(8.1, 60)).toMatchObject({ kind: 'breathe', phase: 'exhale', left: 6 });
  // 60 − 10 s dan 5 ciclos de 9: acaba en 50 s, a 10 del final.
  expect(at(49.9, 60)).toMatchObject({ kind: 'breathe', phase: 'exhale' });
  expect(at(50, 60)).toMatchObject({ kind: 'ready' });
});

it('solo ciclos completos y siempre termina al menos 5 s antes', () => {
  for (const rhythm of ['bajar', 'suave', 'suspiro'] as const)
    for (let total = 15; total <= 240; total++) {
      expect(['ready', undefined], `${rhythm} ${total}`).toContain(at(total - 5, total, rhythm)?.kind);
      let last: string | undefined;
      for (let s = 0; s <= total; s += 0.5) {
        const g = at(s, total, rhythm);
        if (g?.kind === 'ready' && last) expect(last, `${rhythm} ${total}`).toBe('exhale');
        last = g?.kind === 'breathe' ? g.phase : undefined;
      }
    }
});

it('sin guía si no caben dos ciclos o la persona no la quiere', () => {
  expect(at(6, 20)).toBeNull();
  expect(at(6, 27)).toBeNull();
  expect(at(6, 28)).toMatchObject({ kind: 'breathe' });
  expect(at(6, 60, 'off')).toBeNull();
});

it('+15 s durante la guía sigue el mismo ciclo, sin saltos', () => {
  const plan = planRest('bajar', 45_000);
  const before = guideAt(plan, 20_000);
  const longer = replan(plan, { rhythm: 'bajar', totalMs: 60_000 }, 20_000);
  expect(guideAt(longer, 20_000)).toEqual(before);
  expect(guideAt(plan, 42_000)).toMatchObject({ kind: 'ready' });
  expect(guideAt(longer, 42_000)).toMatchObject({ kind: 'breathe' });
});

it('+15 s después de «Prepárate» empieza un ciclo nuevo con la inhalación', () => {
  const plan = planRest('bajar', 45_000);
  const again = replan(plan, { rhythm: 'bajar', totalMs: 60_000 }, 43_000);
  expect(guideAt(again, 43_000)).toMatchObject({ kind: 'breathe', phase: 'inhale' });
  expect(guideAt(again, 55_000)).toMatchObject({ kind: 'ready' });
});

it('cambiar de ritmo empieza ese ritmo desde la inhalación', () => {
  const next = replan(planRest('bajar', 90_000), { rhythm: 'suspiro', totalMs: 90_000 }, 30_500);
  expect(guideAt(next, 30_500)).toMatchObject({ kind: 'breathe', phase: 'inhale', hint: 'Por la nariz' });
  expect(guideAt(next, 32_600)).toMatchObject({ phase: 'inhale_topup' });
});
