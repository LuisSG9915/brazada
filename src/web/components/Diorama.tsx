import { useEffect, useState } from 'preact/hooks';
import { sceneTime, type SceneProps, type SceneTime } from '../../shared/scene';
import { getMascotName } from '../mascot-name';
import { useTali, type TaliScene } from '../tali';
import { getUserTz } from '../today';
import { Mascot, type MascotMood } from './Mascot';

const SKY: Record<SceneTime, { top: string; bottom: string; back: string; front: string }> = {
  dawn: { top: '#f2b892', bottom: '#fbe3cc', back: '#c9d5c4', front: '#8fa88b' },
  afternoon: { top: '#9ec1b0', bottom: '#dfece4', back: '#c9d5c4', front: '#8fa88b' },
  night: { top: '#232b45', bottom: '#3c4a70', back: '#2e3a54', front: '#263344' },
};

const localHour = () =>
  Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: getUserTz(), hour: '2-digit', hourCycle: 'h23' }).format(new Date()),
  );

/** Hora local de la persona; se pone al día cada minuto y al volver a la app. */
function useLocalHour(): number {
  const [hour, setHour] = useState(localHour);
  useEffect(() => {
    const update = () => {
      if (document.visibilityState === 'visible') setHour(localHour());
    };
    document.addEventListener('visibilitychange', update);
    const timer = setInterval(update, 60_000);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return hour;
}

function Celestial({ time }: { time: SceneTime }) {
  if (time === 'night') {
    return (
      <g>
        <path d="M312 30 A14 14 0 1 0 326 46 A11 11 0 1 1 312 30 Z" fill="#fef3c7" />
        <g fill="#fff" opacity="0.8">
          <circle cx="62" cy="32" r="1.6" />
          <circle cx="128" cy="24" r="1.4" />
          <circle cx="242" cy="30" r="1.8" />
          <circle cx="282" cy="54" r="1.2" />
        </g>
      </g>
    );
  }
  const [x, y] = time === 'dawn' ? [72, 58] : [300, 40];
  return (
    <g fill="#fff6df">
      <circle cx={x} cy={y} r="28" opacity="0.25" />
      <circle cx={x} cy={y} r="17" />
    </g>
  );
}

function SceneBackdrop({ scene, time }: { scene: TaliScene; time: SceneTime }) {
  const c = SKY[time];
  if (scene === 'azotea') {
    const wall = time === 'night' ? '#3d332d' : '#d6c1a7';
    const rail = time === 'night' ? '#5c4e44' : '#9c866c';
    const deck = time === 'night' ? '#2c2520' : '#c9b296';
    return (
      <>
        <rect class="dio-bg" x="0" y="138" width="390" height="47" fill={deck} />
        <path class="dio-bg" d="M0 116 H68 V142 H0 Z M312 108 H390 V142 H312 Z" fill={wall} opacity="0.72" />
        <path d="M0 132 H390 M0 138 H390" stroke={rail} stroke-width="2" />
        <path
          d="M40 132 V138 M96 132 V138 M152 132 V138 M238 132 V138 M294 132 V138 M350 132 V138"
          stroke={rail}
          stroke-width="1.6"
        />
        <g transform="translate(332 122)">
          <rect x="0" y="10" width="18" height="10" rx="2" fill="#c85a32" />
          <path d="M9 10 C4 4, 2 0, 9 2 C16 0, 14 4, 9 10 Z" fill={time === 'night' ? '#6f9973' : '#4f6f52'} />
        </g>
      </>
    );
  }
  if (scene === 'playa') {
    const sea = time === 'night' ? '#254457' : '#74b8c7';
    const sand = time === 'night' ? '#6e5e4b' : '#ebd5b3';
    return (
      <>
        <rect class="dio-bg" x="0" y="128" width="390" height="57" fill={sea} opacity="0.88" />
        <path
          d="M24 140 Q42 135 60 140 M180 136 Q200 131 220 136 M280 142 Q298 137 316 142"
          fill="none"
          stroke="#fffdf9"
          stroke-width="1.6"
          stroke-linecap="round"
          opacity="0.55"
        />
        <path class="dio-bg" d="M0 152 Q125 138 250 150 T390 146 L390 185 L0 185 Z" fill={sand} />
      </>
    );
  }
  if (scene === 'bosque') {
    const pine = time === 'night' ? '#1f332c' : '#53735b';
    const mist = time === 'night' ? '#3d4f5c' : '#f1f5f0';
    return (
      <>
        <path class="dio-bg" d="M0 142 Q105 104 220 132 T390 124 L390 185 L0 185 Z" fill={c.back} />
        <g fill={pine} opacity="0.85">
          <path d="M40 150 L54 114 L68 150 Z M62 152 L74 122 L86 152 Z M304 150 L318 110 L332 150 Z M328 152 L342 120 L356 152 Z" />
        </g>
        <rect x="0" y="136" width="390" height="16" fill={mist} opacity="0.32" />
        <path class="dio-bg" d="M0 156 Q145 132 265 152 T390 146 L390 185 L0 185 Z" fill={c.front} />
      </>
    );
  }
  return (
    <>
      <path class="dio-bg" d="M0 142 Q105 98 220 132 T390 124 L390 185 L0 185 Z" fill={c.back} />
      <path class="dio-bg" d="M0 154 Q145 124 265 148 T390 144 L390 185 L0 185 Z" fill={c.front} />
    </>
  );
}

/** Escenario de Hoy: el cielo sigue la hora, el fondo sigue la escena elegida y cada elemento refleja un registro real. */
export function Diorama({
  isToday,
  items,
  mood,
  waterMl = 0,
  onMascot,
}: {
  isToday: boolean;
  items: SceneProps;
  mood: MascotMood;
  waterMl?: number;
  onMascot: () => void;
}) {
  const { scene } = useTali();
  const time = sceneTime(useLocalHour(), isToday);
  const c = SKY[time];
  const name = getMascotName();
  const plantStage = waterMl >= 1500 ? 3 : waterMl >= 750 ? 2 : waterMl > 0 ? 1 : 0;

  return (
    <div class="diorama" data-time={time} data-scene={scene}>
      <svg viewBox="0 0 390 185" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <defs>
          <linearGradient id="diorama-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color={c.top} />
            <stop offset="100%" stop-color={c.bottom} />
          </linearGradient>
        </defs>
        <rect class="dio-bg" width="390" height="185" fill="url(#diorama-sky)" />
        <path
          d="M35 125 Q195 -10 355 125"
          fill="none"
          stroke="#fff"
          stroke-width="1.2"
          stroke-dasharray="4 5"
          opacity="0.4"
        />
        <g class="dio-bg">
          <Celestial time={time} />
        </g>
        <SceneBackdrop scene={scene} time={time} />
        {plantStage > 0 && (
          <g data-item="plant" data-stage={String(plantStage)} transform="translate(22 132)">
            <ellipse cx="14" cy="24" rx="12" ry="3" fill="#2d2a26" opacity="0.18" />
            <path d="M5 13 H23 L21 24 H7 Z" fill="#c85a32" />
            <rect x="3" y="10" width="22" height="4" rx="1.5" fill="#d97149" />
            <path
              d="M14 10 V3"
              stroke={time === 'night' ? '#8fb392' : '#4f6f52'}
              stroke-width="2"
              stroke-linecap="round"
            />
            <path d="M14 7 C9 6, 7 2, 11 1 C13 2, 14 5, 14 7 Z" fill={time === 'night' ? '#8fb392' : '#5e8d68'} />
            {plantStage >= 2 && (
              <path d="M14 6 C19 5, 21 1, 17 0 C15 1, 14 4, 14 6 Z" fill={time === 'night' ? '#8fb392' : '#5e8d68'} />
            )}
            {plantStage >= 3 && (
              <g transform="translate(14 -1)">
                <circle r="3.4" fill="#f0b429" />
                <circle r="1.4" fill="#fffdf9" />
              </g>
            )}
          </g>
        )}
        {items.food && (
          <g data-item="food" transform="translate(56 128)">
            <ellipse cx="22" cy="24" rx="20" ry="4" fill="#2d2a26" opacity="0.2" />
            <path d="M5 13 H39 Q37 25 28 25 H16 Q7 25 5 13 Z" fill="#c85a32" />
            <ellipse cx="22" cy="13" rx="17" ry="4.5" fill="#fffdf9" stroke="#c85a32" stroke-width="1.5" />
            <path
              class="tali-steam"
              d="M16 6 Q18 1 16 -4 M23 5 Q25 0 23 -5 M29 6 Q31 1 29 -4"
              stroke="#fffdf9"
              stroke-width="1.8"
              fill="none"
              stroke-linecap="round"
            />
          </g>
        )}
        {items.workout && (
          <g data-item="workout" transform="translate(296 108)">
            <path
              d="M10 0 V40"
              stroke={time === 'night' ? '#e5dec9' : '#3d405b'}
              stroke-width="2.4"
              stroke-linecap="round"
            />
            <path d="M10 2 L34 10 L10 18 Z" fill="#c85a32" />
          </g>
        )}
        {items.recovery && (
          <g
            data-item="recovery"
            transform="translate(0 -18)"
            stroke={time === 'night' ? '#a9c3a6' : '#3f5b42'}
            stroke-width="2"
            fill="none"
            stroke-linecap="round"
          >
            <path d="M122 172 Q122 163 116 160 M122 172 Q122 163 128 161 M268 170 Q268 161 262 158 M268 170 Q268 161 274 159" />
            <g fill="#fde68a" stroke="none">
              <circle cx="122" cy="157" r="3.5" />
              <circle cx="268" cy="155" r="3.5" />
            </g>
          </g>
        )}
      </svg>
      <button type="button" class="diorama-tali" aria-label={`Abrir vestidor de ${name}`} onClick={onMascot}>
        <Mascot mood={mood} size={124} name={name} />
      </button>
    </div>
  );
}
