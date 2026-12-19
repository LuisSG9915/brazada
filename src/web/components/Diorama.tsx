import { useEffect, useState } from 'preact/hooks';
import { sceneTime, type SceneProps, type SceneTime } from '../../shared/scene';
import { getMascotName } from '../mascot-name';
import { getUserTz } from '../today';
import { Mascot, type MascotMood } from './Mascot';

const SKY: Record<SceneTime, { top: string; bottom: string; back: string; front: string }> = {
  dawn: { top: '#f2b892', bottom: '#fbe3cc', back: '#c9d5c4', front: '#8fa88b' },
  afternoon: { top: '#9ec1b0', bottom: '#dfece4', back: '#c9d5c4', front: '#8fa88b' },
  night: { top: '#232b45', bottom: '#3c4a70', back: '#2e3a54', front: '#263344' },
};

const localHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: getUserTz(), hour: '2-digit', hourCycle: 'h23' }).format(new Date()));

/** Hora local de la persona; se pone al día cada minuto y al volver a la app. */
function useLocalHour(): number {
  const [hour, setHour] = useState(localHour);
  useEffect(() => {
    const update = () => { if (document.visibilityState === 'visible') setHour(localHour()); };
    document.addEventListener('visibilitychange', update);
    const timer = setInterval(update, 60_000);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', update); };
  }, []);
  return hour;
}

function Celestial({ time }: { time: SceneTime }) {
  if (time === 'night') {
    return (
      <g>
        <path d="M312 30 A14 14 0 1 0 326 46 A11 11 0 1 1 312 30 Z" fill="#fef3c7" />
        <g fill="#fff" opacity="0.8">
          <circle cx="62" cy="32" r="1.6" /><circle cx="128" cy="24" r="1.4" /><circle cx="242" cy="30" r="1.8" /><circle cx="282" cy="54" r="1.2" />
        </g>
      </g>
    );
  }
  const [x, y] = time === 'dawn' ? [72, 58] : [300, 40];
  return <g fill="#fff6df"><circle cx={x} cy={y} r="28" opacity="0.25" /><circle cx={x} cy={y} r="17" /></g>;
}

/** Escenario de Hoy: el cielo sigue la hora y cada elemento aparece con un registro real. */
export function Diorama({ isToday, items, mood, onMascot }: { isToday: boolean; items: SceneProps; mood: MascotMood; onMascot: () => void }) {
  const time = sceneTime(useLocalHour(), isToday);
  const c = SKY[time];
  const name = getMascotName();
  return (
    <div class="diorama" data-time={time}>
      <svg viewBox="0 0 390 185" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <defs>
          <linearGradient id="diorama-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color={c.top} /><stop offset="100%" stop-color={c.bottom} />
          </linearGradient>
        </defs>
        <rect class="dio-bg" width="390" height="185" fill="url(#diorama-sky)" />
        <path d="M35 125 Q195 -10 355 125" fill="none" stroke="#fff" stroke-width="1.2" stroke-dasharray="4 5" opacity="0.4" />
        <g class="dio-bg"><Celestial time={time} /></g>
        <path class="dio-bg" d="M0 142 Q105 98 220 132 T390 124 L390 185 L0 185 Z" fill={c.back} />
        <path class="dio-bg" d="M0 154 Q145 124 265 148 T390 144 L390 185 L0 185 Z" fill={c.front} />
        {items.food && (
          <g data-item="food" transform="translate(56 128)">
            <ellipse cx="22" cy="24" rx="20" ry="4" fill="#2d2a26" opacity="0.2" />
            <path d="M5 13 H39 Q37 25 28 25 H16 Q7 25 5 13 Z" fill="#c85a32" />
            <ellipse cx="22" cy="13" rx="17" ry="4.5" fill="#fffdf9" stroke="#c85a32" stroke-width="1.5" />
            <path class="tali-steam" d="M16 6 Q18 1 16 -4 M23 5 Q25 0 23 -5 M29 6 Q31 1 29 -4" stroke="#fffdf9" stroke-width="1.8" fill="none" stroke-linecap="round" />
          </g>
        )}
        {items.workout && (
          <g data-item="workout" transform="translate(296 108)">
            <path d="M10 0 V40" stroke={time === 'night' ? '#e5dec9' : '#3d405b'} stroke-width="2.4" stroke-linecap="round" />
            <path d="M10 2 L34 10 L10 18 Z" fill="#c85a32" />
          </g>
        )}
        {items.recovery && (
          <g data-item="recovery" transform="translate(0 -18)" stroke={time === 'night' ? '#a9c3a6' : '#3f5b42'} stroke-width="2" fill="none" stroke-linecap="round">
            <path d="M122 172 Q122 163 116 160 M122 172 Q122 163 128 161 M268 170 Q268 161 262 158 M268 170 Q268 161 274 159" />
            <g fill="#fde68a" stroke="none"><circle cx="122" cy="157" r="3.5" /><circle cx="268" cy="155" r="3.5" /></g>
          </g>
        )}
      </svg>
      <button type="button" class="diorama-tali" aria-label={`Abrir vestidor de ${name}`} onClick={onMascot}>
        <Mascot mood={mood} size={124} name={name} />
      </button>
    </div>
  );
}
