import { WeeklyBufferNote } from './WeeklyBufferNote';
import { isWide, rangeText, remainingLabel, type KcalRange } from '../../shared/kcal-range';
import { fmtVolume, mlToFlOz } from '../../shared/units';
import { getUnits } from '../units';
import { round1, type Day } from '../day-local';
import { isGentleMode } from '../gentle-mode';
import { IconCamera, IconCheck, IconPlus } from './Icons';
import { DayCompleteToggle } from './DayCompleteToggle';
import { MacroBar } from './MacroBar';

function gap(rem: number, unit: string, what: string) {
  const r = Math.round(rem);
  return r > 0
    ? `Faltan ${r} ${unit}${what}`
    : `Meta de ${what.replace(/^ de /, '') || unit} cumplida (+${-r} ${unit})`;
}

function Row({
  label,
  value,
  target,
  unit,
  pct,
  color,
  children,
}: {
  label: string;
  value: string | number;
  target: number | null;
  unit: string;
  pct: number | null;
  color: string;
  children?: preact.ComponentChildren;
}) {
  return (
    <li>
      <div class="nutri-line">
        <span class="legend-label">{label}</span>
        <span class="num legend-num">
          {value}
          {target != null ? <span class="muted"> / {Math.round(target)}</span> : null} {unit}
        </span>
      </div>
      {pct != null && (
        <div class="nutri-bar" aria-hidden="true">
          <span style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: color }} />
        </div>
      )}
      {children}
    </li>
  );
}

const pct = (n: number, target: number | null | undefined) => (target ? (n / target) * 100 : null);

type Props = {
  day: Day;
  kcalRange: KcalRange | null;
  detail: boolean;
  date: string | null;
  onAddWater: () => void;
  onUndoWater: (id: string) => void;
};

/** Pilar de nutrición: kcal, proteína y agua con su meta, y captura a un toque. `date` solo en días pasados. */
export function NutritionCard({ day, kcalRange, detail, date, onAddWater, onUndoWater }: Props) {
  const units = getUnits();
  const t = day.targets;
  const c = day.consumed;
  const lastWater = day.water_logs?.at(-1) ?? null;
  const range = kcalRange && isWide(kcalRange) ? kcalRange : null;
  const kcalNote = range && t ? remainingLabel(t.kcal, range) : null;
  const note = (done: boolean, text: string) => (
    <p class={done ? 'gap-note done' : 'gap-note'}>
      {done && <IconCheck size={14} />}
      <span>{text}</span>
    </p>
  );

  return (
    <section class="card pillar pillar-food" aria-label="Metas principales">
      <div class="pillar-head">
        <h2>Nutrición</h2>
        <div class="pillar-actions">
          <a
            class="chip solid"
            href={`/comida/nueva?captura=foto${date ? `&date=${date}` : ''}`}
            aria-label="Foto de comida"
          >
            <IconCamera size={18} />
            Foto
          </a>
          <a class="chip" href={`/comida/nueva${date ? `?date=${date}` : ''}`} aria-label="Añadir comida">
            <IconPlus size={16} />
            Añadir
          </a>
        </div>
      </div>
      <ul class="nutri-list">
        {!isGentleMode() && (
          <Row
            label="Calorías"
            unit="kcal"
            value={range ? rangeText(range) : Math.round(c.kcal)}
            target={t?.kcal ?? null}
            pct={pct(c.kcal, t?.kcal)}
            color="var(--terra)"
          >
            {day.remaining &&
              note(day.remaining.kcal <= 0 && !kcalNote, kcalNote ?? gap(day.remaining.kcal, 'kcal', ''))}
          </Row>
        )}
        <Row
          label="Proteína"
          unit="g"
          value={Math.round(c.protein_g)}
          target={t?.protein_g ?? null}
          pct={pct(c.protein_g, t?.protein_g)}
          color="var(--olive)"
        >
          {day.remaining && note(day.remaining.protein_g <= 0, gap(day.remaining.protein_g, 'g', ' de proteína'))}
        </Row>
        <Row
          label="Agua"
          unit={units === 'imperial' ? 'fl oz' : 'ml'}
          value={units === 'imperial' ? Math.round(mlToFlOz(day.water_ml)) : Math.round(day.water_ml)}
          target={t?.water_ml ? (units === 'imperial' ? mlToFlOz(t.water_ml) : t.water_ml) : null}
          pct={pct(day.water_ml, t?.water_ml || undefined)}
          color="var(--night)"
        >
          <div class="meal-actions">
            <button
              type="button"
              class="link"
              aria-label={`Agregar ${fmtVolume(250, units)} de agua`}
              onClick={onAddWater}
            >
              +{fmtVolume(250, units)}
            </button>
            {lastWater && (
              <button
                type="button"
                class="link"
                aria-label="Quitar último vaso de agua"
                onClick={() => onUndoWater(lastWater.id)}
              >
                Quitar último vaso (−{fmtVolume(lastWater.ml, units)})
              </button>
            )}
          </div>
        </Row>
      </ul>
      {day.planned_projection?.active && (
        <p class="muted planned-note">
          {day.planned_projection.label}
          {!isGentleMode() && (
            <>
              {' '}
              (+<span class="num">{day.planned_projection.exercise_kcal}</span> kcal)
            </>
          )}
        </p>
      )}
      {day.kcal_note === 'embarazo' && (
        <p class="muted planned-note">
          En embarazo o lactancia no mostramos una meta de calorías, porque tu cuerpo necesita energía extra que la app
          no puede calcular. Defínela con tu profesional de salud.
        </p>
      )}
      {!isGentleMode() && (day.active_extra_kcal ?? 0) > 0 && (
        <p class="muted planned-note">
          Tu actividad de hoy según el reloj sube la meta (+<span class="num">{day.active_extra_kcal}</span> kcal)
        </p>
      )}
      {!isGentleMode() && day.weekly_buffer?.meaningful && day.weekly_buffer.message && (
        <WeeklyBufferNote class="muted planned-note" message={day.weekly_buffer.message} />
      )}
      {(day.avg7.kcal > 0 || day.avg7.protein_g > 0) && (
        <p class="muted planned-note">
          Promedio de 7 días:{' '}
          {!isGentleMode() && (
            <>
              <span class="num">{day.avg7.kcal}</span> kcal ·{' '}
            </>
          )}
          <span class="num">{day.avg7.protein_g} g</span> de proteína
        </p>
      )}
      <DayCompleteToggle date={day.date} refreshKey={day} disabled={!day.meals?.length} />
      <details class="more more-macros">
        <summary>Ver carbohidratos y grasa</summary>
        <MacroBar small label="Carbohidratos" unit="g" consumed={c.carbs_g} target={t?.carbs_g ?? null} />
        <MacroBar small label="Grasa" unit="g" consumed={c.fat_g} target={t?.fat_g ?? null} />
      </details>
      {detail && (
        <details class="more more-micros">
          <summary>Ver micronutrientes</summary>
          <dl class="metric-grid" aria-label="Micronutrientes">
            <div>
              <dt>Fibra</dt>
              <dd class="num">{round1(c.fiber_g)} g</dd>
            </div>
            <div>
              <dt>Sodio</dt>
              <dd class="num">{`${day.sodium_incomplete ? 'al menos ' : ''}${Math.round(c.sodium_mg)} mg`}</dd>
            </div>
            <div>
              <dt>Potasio</dt>
              <dd class="num">{Math.round(c.potassium_mg)} mg</dd>
            </div>
            <div>
              <dt>Magnesio</dt>
              <dd class="num">{Math.round(c.magnesium_mg)} mg</dd>
            </div>
            <div>
              <dt>Calcio</dt>
              <dd class="num">{Math.round(c.calcium_mg)} mg</dd>
            </div>
            <div>
              <dt>Hierro</dt>
              <dd class="num">{round1(c.iron_mg)} mg</dd>
            </div>
          </dl>
        </details>
      )}
    </section>
  );
}
