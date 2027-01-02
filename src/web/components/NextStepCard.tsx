import type { ComponentChildren } from 'preact';
import { fmtVolume } from '../../shared/units';
import { getUnits } from '../units';
import { useEffect, useRef, useState } from 'preact/hooks';
import { IconChevronRight, IconMoon, IconPlay, IconSparkles, IconUser, IconUtensils, IconCheck } from './Icons';
import { addWater } from '../water';
import { syncNow } from '../db/sync';
import { queryDate, todayLocal } from '../today';

export type NextStep =
  | { kind: 'perfil' }
  | { kind: 'checkin'; href: string }
  | { kind: 'comida'; href: string }
  | { kind: 'cerrar'; href: string; proteinG: number }
  | { kind: 'entreno'; href: string; suggestion: { title: string; summary: string } | null }
  /** El entreno planeado para hoy, aún sin hacer. */
  | { kind: 'toca'; href: string; text: string }
  /** Nada urgente, pero algo de hoy sigue abierto. */
  | { kind: 'falta'; href: string; proteinG: number | null; meds: number }
  /** Aún no se sabe si falta algo: mejor no decir nada que decir «Todo al día». */
  | { kind: 'espera' }
  | { kind: 'listo' };

/** Elige el único paso que se muestra, por prioridad. `plan` evita duplicar la línea del plan del día. */
export function pickNextStep(a: {
  hasTargets: boolean;
  hasWellness: boolean;
  mealCount: number;
  workoutCount: number;
  hasPlan: boolean;
  suggestion: { title: string; summary: string } | null;
  suffix: string;
  /** Gramos de proteína que faltan si ya es hora de cerrar el día (tarde y con hueco); si no, null. */
  closeProteinG?: number | null;
  /** Entreno planeado para hoy y sin hacer; null si no hay, ya se hizo o es otro día. */
  planned?: { text: string; href: string } | null;
  /** Proteína y tomas de hoy sin cubrir; `meds: null` mientras se leen. Sin él (otro día), no se miran. */
  pending?: { proteinG: number | null; meds: number | null } | null;
}): NextStep {
  if (!a.hasTargets) return { kind: 'perfil' };
  if (!a.hasWellness) return { kind: 'checkin', href: `/checkin${a.suffix}` };
  if (a.mealCount === 0) return { kind: 'comida', href: `/comida/nueva${a.suffix}` };
  if (a.closeProteinG != null) return { kind: 'cerrar', href: `/cerrar-dia${a.suffix}`, proteinG: a.closeProteinG };
  if (a.planned) return { kind: 'toca', ...a.planned };
  if (a.workoutCount === 0 && !a.hasPlan)
    return { kind: 'entreno', href: `/entreno/sugerido${a.suffix}`, suggestion: a.suggestion };
  if (a.pending) {
    const { proteinG, meds } = a.pending;
    if (meds == null) return { kind: 'espera' };
    if (meds || proteinG != null)
      return { kind: 'falta', href: meds ? '/medicamentos?desde=hoy' : `/comida/nueva${a.suffix}`, proteinG, meds };
  }
  return { kind: 'listo' };
}

function Shell({ href, icon, children }: { href?: string; icon: ComponentChildren; children: ComponentChildren }) {
  const body = (
    <>
      <span class="next-icon">{icon}</span>
      <span class="next-text">{children}</span>
      {href && <IconChevronRight size={18} />}
    </>
  );
  return href ? (
    <a class="next-card" href={href}>
      {body}
    </a>
  ) : (
    <div class="next-card done">{body}</div>
  );
}

export function NextStepCard({
  step,
  fuelingTip,
  date,
}: {
  step: NextStep;
  fuelingTip?: string | null;
  date?: string;
}) {
  const [waterBusy, setWaterBusy] = useState(false);
  const [waterDone, setWaterDone] = useState(false);
  const doneTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (doneTimer.current) clearTimeout(doneTimer.current);
    },
    [],
  );

  async function onQuickWater() {
    if (waterBusy) return;
    setWaterBusy(true);
    try {
      await addWater(date ?? queryDate() ?? todayLocal(), 500);
      void syncNow().catch(() => undefined);
      setWaterDone(true);
      if (doneTimer.current) clearTimeout(doneTimer.current);
      doneTimer.current = setTimeout(() => setWaterDone(false), 1800);
    } finally {
      setWaterBusy(false);
    }
  }

  const activeDate = date ?? queryDate();
  const postWorkoutHref =
    activeDate && activeDate !== todayLocal()
      ? `/comida?slot=post_entreno&date=${activeDate}`
      : '/comida?slot=post_entreno';

  let card: ComponentChildren;
  switch (step.kind) {
    case 'perfil':
      card = (
        <Shell href="/perfil/cuerpo" icon={<IconUser size={22} />}>
          <strong>Completa tu perfil</strong> para calcular tus metas
        </Shell>
      );
      break;
    case 'checkin':
      card = (
        <Shell href={step.href} icon={<IconMoon size={22} />}>
          <strong>Check-in matutino:</strong> ánimo, sueño, energía y dolor en 10 segundos
        </Shell>
      );
      break;
    case 'comida':
      card = (
        <Shell href={step.href} icon={<IconUtensils size={22} />}>
          <strong>Registra tu primera comida</strong> del día
        </Shell>
      );
      break;
    case 'cerrar':
      card = (
        <Shell href={step.href} icon={<IconSparkles size={22} />}>
          <strong>Cierra tu día:</strong> te faltan {step.proteinG} g de proteína. Te sugiero qué comer
        </Shell>
      );
      break;
    case 'entreno':
      card = (
        <Shell href={step.href} icon={<IconSparkles size={22} />}>
          {step.suggestion ? (
            <>
              <strong>{step.suggestion.title}</strong> · <span class="muted">{step.suggestion.summary}</span>
            </>
          ) : (
            <>
              <strong>¿Qué entreno hoy?</strong> Sugerencia según tu sueño y carga
            </>
          )}
        </Shell>
      );
      break;
    case 'toca':
      card = (
        <Shell href={step.href} icon={<IconPlay size={22} />}>
          <strong>Hoy toca:</strong> {step.text}
        </Shell>
      );
      break;
    case 'falta':
      card = (
        <Shell href={step.href} icon={<IconSparkles size={22} />}>
          <strong>Vas bien.</strong> Hoy falta:{' '}
          {[
            step.proteinG != null && `${step.proteinG} g de proteína`,
            step.meds && `${step.meds} ${step.meds === 1 ? 'toma' : 'tomas'} por marcar`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Shell>
      );
      break;
    case 'espera':
      card = null;
      break;
    default:
      card = (
        <Shell icon={<IconCheck size={22} />}>
          <strong>Todo al día.</strong> Buen trabajo.
        </Shell>
      );
  }
  return (
    <>
      {card}
      {fuelingTip && step.kind !== 'perfil' && (
        <div class="card fueling-tip" aria-label="Nutrición para tu entreno">
          <p class="muted">{fuelingTip}</p>
          <div class="chips">
            <button
              type="button"
              class={`chip${waterDone ? ' on' : ''}`}
              disabled={waterBusy}
              aria-live="polite"
              onClick={() => void onQuickWater()}
            >
              {waterDone ? `+${fmtVolume(500, getUnits())} ✓` : `+${fmtVolume(500, getUnits())}`}
            </button>
            <a class="chip" href={postWorkoutHref}>
              Registrar post-entreno
            </a>
          </div>
        </div>
      )}
    </>
  );
}
