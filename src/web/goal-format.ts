import { MEASURES } from '../shared/body-measures';
import { fmtMmSs } from '../shared/css';
import { formatShortDateEs } from '../shared/dates';
import type { Goal } from '../shared/goals';
import { M_PER_YD, fmtLength, fmtWeight } from '../shared/units';
import type { GoalView } from './db/goals';
import { getUnits, mToSwim, swimUnit } from './units';

/** Segundos por 100 m → por 100 de la unidad de alberca elegida. */
export const paceOut = (s: number) => (getUnits() === 'imperial' ? s * M_PER_YD : s);
export const paceIn = (s: number) => (getUnits() === 'imperial' ? s / M_PER_YD : s);

export function fmtGoalValue(kind: Goal['kind'], v: number): string {
  if (kind === 'weight' || kind === 'strength') return fmtWeight(v, getUnits());
  if (kind === 'measure') return fmtLength(v, getUnits());
  if (kind === 'swim_distance') return `${mToSwim(v)} ${swimUnit()}`;
  if (kind === 'swim_pace') return `${fmtMmSs(paceOut(v))} /100 ${swimUnit()}`;
  return `${v} ${v === 1 ? 'semana' : 'semanas'}`;
}

export function goalTitle({ goal: g, exerciseName }: GoalView): string {
  if (g.kind === 'weekly')
    return `${g.target_value} ${g.target_value === 1 ? 'entreno' : 'entrenos'} por semana, ${fmtGoalValue('weekly', g.target_weeks ?? 1)}`;
  const v = fmtGoalValue(g.kind, g.target_value);
  if (g.kind === 'strength') return `${exerciseName ?? 'Fuerza'} ${v} × ${g.target_reps}`;
  if (g.kind === 'measure') return `${MEASURES.find((m) => m.key === g.metric)?.label ?? 'Medida'} ${v}`;
  if (g.kind === 'swim_distance') return `Nadar ${v} en una sesión`;
  if (g.kind === 'swim_pace') return `Nadar a ${v}`;
  return `Peso ${v}`;
}

/** Cifra final: en las semanales la meta son las semanas, no los entrenos. */
export const goalEnd = (g: Goal) => (g.kind === 'weekly' ? (g.target_weeks ?? 1) : g.target_value);

/** «Vas en 70 kg · Faltan 10 kg». */
export function goalStatus({ goal: g, progress: p }: GoalView, week: number): string {
  if (g.kind === 'weekly')
    return `${p.current} de ${fmtGoalValue('weekly', goalEnd(g))} · Esta semana: ${week >= g.target_value ? '✓ ' : ''}${week} de ${g.target_value}`;
  const left = Math.abs(g.target_value - p.current);
  const gap =
    g.kind === 'swim_pace'
      ? `${Math.max(1, Math.round(paceOut(left)))} s`
      : fmtGoalValue(g.kind, Math.round(left * 10) / 10);
  if (p.current === 0) return 'Aún sin registros';
  return `Vas en ${fmtGoalValue(g.kind, p.current)} · Faltan ${gap}`;
}

const year = (d: string) => d.slice(0, 4);
export const fmtGoalDate = (d: string, today: string) =>
  `${formatShortDateEs(d)}${year(d) === year(today) ? '' : ` ${year(d)}`}`;
