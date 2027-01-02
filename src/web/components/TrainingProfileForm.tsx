import { useEffect, useRef, useState } from 'preact/hooks';
import {
  COMBINE_LABEL,
  COMBINE_OPTIONS,
  GYM_EQUIPMENT,
  HOME_EQUIPMENT,
  POOL_EQUIPMENT,
  canCombine,
  withCombine,
  type Activity,
  type Combine,
  type DayActivity,
  type TrainingProfile,
} from '../../shared/training-profile';
import { IconChevronRight } from './Icons';
import { availableModes } from '../../shared/day-builders';
import { COMBINE_MIN_MINUTES } from '../../shared/combined-session';

type Value = Omit<TrainingProfile, 'updated_at'>;
type Place = 'natacion' | 'gimnasio' | 'casa';

export const ACTIVITY_LABEL: Record<DayActivity, string> = {
  natacion: 'Natación',
  gimnasio: 'Gimnasio',
  casa: 'En casa',
  caminata: 'Caminata',
  carrera: 'Correr',
  bici: 'Bici',
  futbol: 'Fútbol',
  descanso: 'Descanso',
};
export const DAY_LABEL = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const EQUIP_LABEL: Record<string, string> = {
  aletas: 'Aletas',
  paletas: 'Paletas',
  pull_buoy: 'Pull buoy',
  snorkel: 'Snorkel',
  tabla: 'Tabla',
  barra: 'Barra y discos',
  maquinas: 'Máquinas',
  poleas: 'Poleas',
  mancuernas: 'Mancuernas',
  kettlebell: 'Kettlebell',
  ligas: 'Ligas',
  pelota: 'Pelota',
  tapete: 'Tapete',
};
const ALL_ACTIVITIES: Activity[] = ['natacion', 'gimnasio', 'casa', 'caminata', 'carrera', 'bici', 'futbol'];
const MINUTES = Array.from({ length: 8 }, (_, i) => (i + 1) * 15);
const POOL_LINE = 'Suponemos que tu alberca tiene aletas, paletas, pull buoy, snorkel y tabla. ¿Falta algo?';
const GYM_LINE =
  'Suponemos que tu gimnasio tiene barra y discos, máquinas, poleas, mancuernas, kettlebell, ligas y pelota. ¿Falta algo?';

/** Lo que se hace ese día, en una línea. */
function daySummary(d: Value['week'][number]): string {
  if (d.activity === 'descanso') return ACTIVITY_LABEL.descanso;
  const combine = canCombine(d) && d.minutes >= COMBINE_MIN_MINUTES ? d.combine : undefined;
  return [
    ACTIVITY_LABEL[d.activity],
    `${d.minutes} min`,
    d.coach && 'con entrenador',
    combine && `pesas + ${COMBINE_LABEL[combine].toLowerCase()}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

const toggle = <T,>(list: readonly T[], item: T) =>
  list.includes(item) ? list.filter((i) => i !== item) : [...list, item];

function Chip({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  return (
    <label class={on ? 'chip on' : 'chip'}>
      <input type="checkbox" class="sr" checked={on} onChange={onToggle} />
      {label}
    </label>
  );
}

function AssumedEquipment({
  line,
  items,
  selected,
  onToggle,
}: {
  line: string;
  items: readonly string[];
  selected: string[];
  onToggle: (item: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" class="link" aria-expanded={open} onClick={() => setOpen(!open)}>
        {line}
      </button>
      {open && (
        <div class="chips">
          {items.map((i) => (
            <Chip key={i} label={EQUIP_LABEL[i]} on={selected.includes(i)} onToggle={() => onToggle(i)} />
          ))}
        </div>
      )}
    </div>
  );
}

export function TrainingProfileForm({
  value,
  onChange,
  step,
}: {
  value: Value;
  onChange: (v: Value) => void;
  step?: 1 | 2 | 3;
}) {
  // "Nada, solo mi cuerpo" solo se ve marcado tras elegirlo o en un perfil ya guardado con casa.
  const [nothing, setNothing] = useState(
    () =>
      value.onboarding_state !== 'pending' && value.activities.includes('casa') && value.equipment.casa.length === 0,
  );
  const show = (n: 1 | 2 | 3) => step === undefined || step === n;
  /** Un día abierto a la vez: la semana entera a la vista, sin una pila de controles. */
  const [openDay, setOpenDay] = useState(-1);
  const opened = useRef<HTMLLIElement>(null);
  // Al cerrarse el día de arriba todo sube: el recién abierto no debe quedar bajo la cabecera.
  useEffect(() => {
    opened.current?.scrollIntoView?.({ block: 'nearest' });
  }, [openDay]);

  function toggleActivity(a: Activity) {
    const activities = ALL_ACTIVITIES.filter((x) =>
      x === a ? !value.activities.includes(a) : value.activities.includes(x),
    );
    const week = value.week.map((d) =>
      d.activity === a && !activities.includes(a)
        ? withCombine({ ...d, activity: 'descanso' as const, coach: false })
        : d,
    );
    onChange({ ...value, activities, week });
  }
  const setEquip = (place: Place, items: string[]) =>
    onChange({ ...value, equipment: { ...value.equipment, [place]: items } });

  function setDay(i: number, patch: Partial<Value['week'][number]>) {
    onChange({ ...value, week: value.week.map((d, j) => (j === i ? withCombine({ ...d, ...patch }) : d)) });
  }
  function setDayActivity(i: number, activity: DayActivity) {
    const cur = value.week[i];
    const coach = (activity === 'natacion' || activity === 'gimnasio') && cur.coach;
    setDay(i, { activity, coach, ...(cur.activity === 'descanso' ? { minutes: 60 } : {}) });
  }

  const has = (a: Activity) => value.activities.includes(a);
  const modes = availableModes(value.activities);

  return (
    <div class="tp-form">
      {show(1) && (
        <section class="tp-block">
          <h2>¿Qué haces para entrenar?</h2>
          <p class="muted field-hint">Marca todo lo que hagas. Puedes cambiarlo cuando quieras.</p>
          <div class="chips">
            {ALL_ACTIVITIES.map((a) => (
              <Chip key={a} label={ACTIVITY_LABEL[a]} on={has(a)} onToggle={() => toggleActivity(a)} />
            ))}
          </div>
        </section>
      )}

      {show(2) && (has('casa') || has('natacion') || has('gimnasio')) && (
        <section class="tp-block">
          <h2>Tu equipo</h2>
          {has('natacion') && (
            <AssumedEquipment
              line={POOL_LINE}
              items={POOL_EQUIPMENT}
              selected={value.equipment.natacion}
              onToggle={(i) => setEquip('natacion', toggle(value.equipment.natacion, i))}
            />
          )}
          {has('gimnasio') && (
            <AssumedEquipment
              line={GYM_LINE}
              items={GYM_EQUIPMENT}
              selected={value.equipment.gimnasio}
              onToggle={(i) => setEquip('gimnasio', toggle(value.equipment.gimnasio, i))}
            />
          )}
          {has('casa') && (
            <>
              <p class="sublabel">¿Qué tienes en casa?</p>
              <div class="chips">
                {HOME_EQUIPMENT.map((i) => (
                  <Chip
                    key={i}
                    label={EQUIP_LABEL[i]}
                    on={value.equipment.casa.includes(i)}
                    onToggle={() => {
                      setNothing(false);
                      setEquip('casa', toggle(value.equipment.casa, i));
                    }}
                  />
                ))}
                <Chip
                  label="Nada, solo mi cuerpo"
                  on={nothing && value.equipment.casa.length === 0}
                  onToggle={() => {
                    setNothing(true);
                    setEquip('casa', []);
                  }}
                />
              </div>
            </>
          )}
        </section>
      )}

      {show(3) && (
        <section class="tp-block">
          <h2>Tu semana</h2>
          {value.activities.length === 0 && (
            <p class="muted field-hint">Marca al menos una actividad para armar tu semana.</p>
          )}
          {value.activities.length > 0 && <p class="muted field-hint">Toca un día para cambiarlo.</p>}
          <ul class="week-list">
            {value.week.map((d, i) => (
              <li key={i} ref={openDay === i ? opened : undefined}>
                <button
                  type="button"
                  class="week-row"
                  aria-expanded={openDay === i}
                  onClick={() => setOpenDay(openDay === i ? -1 : i)}
                >
                  <strong class="week-name">{DAY_LABEL[i]}</strong>
                  <span class={d.activity === 'descanso' ? 'muted' : ''}>{daySummary(d)}</span>
                  <span class="week-arrow" aria-hidden="true">
                    <IconChevronRight />
                  </span>
                </button>
                {openDay === i && (
                  <div class="week-day">
                    <select
                      aria-label={`${DAY_LABEL[i]}: actividad`}
                      value={d.activity}
                      onChange={(e) => setDayActivity(i, (e.target as HTMLSelectElement).value as DayActivity)}
                    >
                      {modes.map((m) => (
                        <option value={m}>{ACTIVITY_LABEL[m]}</option>
                      ))}
                    </select>
                    {d.activity !== 'descanso' && (
                      <select
                        aria-label={`${DAY_LABEL[i]}: minutos`}
                        value={String(d.minutes)}
                        onChange={(e) => setDay(i, { minutes: Number((e.target as HTMLSelectElement).value) })}
                      >
                        {MINUTES.map((m) => (
                          <option value={String(m)}>{m} min</option>
                        ))}
                      </select>
                    )}
                    {(d.activity === 'natacion' || d.activity === 'gimnasio') && (
                      <label class="week-coach">
                        <input
                          type="checkbox"
                          checked={d.coach}
                          aria-label={`${DAY_LABEL[i]}: con entrenador`}
                          onChange={(e) => setDay(i, { coach: (e.target as HTMLInputElement).checked })}
                        />
                        Con entrenador
                      </label>
                    )}
                    {canCombine(d) && d.minutes >= COMBINE_MIN_MINUTES && (
                      <select
                        aria-label={`${DAY_LABEL[i]}: combinar con`}
                        value={d.combine ?? ''}
                        onChange={(e) =>
                          setDay(i, {
                            combine: ((e.target as HTMLSelectElement).value || undefined) as Combine | undefined,
                          })
                        }
                      >
                        <option value="">Solo pesas</option>
                        {COMBINE_OPTIONS.map((c) => (
                          <option key={c} value={c}>
                            Pesas + {COMBINE_LABEL[c].toLowerCase()}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
