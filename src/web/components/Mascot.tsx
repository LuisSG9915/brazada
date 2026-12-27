import { useId } from 'preact/hooks';
import type { MascotGear, MascotMood } from '../../shared/mascot';
import { DEFAULT_MASCOT_NAME } from '../mascot-name';
import { useTali } from '../tali';

export type { MascotMood };

const LABEL: Record<MascotMood, string> = {
  happy: 'contenta',
  swim: 'despierta',
  rest: 'descansando',
  hydrated: 'hidratada',
  sleepy: 'con sueño',
  strong: 'fuerte',
  celebrating: 'celebrando',
};

const INK = '#28221e';

/** Accesorios: dibujo propio en SVG. Van dentro del cuerpo para moverse con él. */
const GEAR: Record<MascotGear, preact.ComponentChildren> = {
  headband: (
    <g>
      <path d="M40 56 Q70 48 100 56 L101 62 Q70 54 39 62 Z" fill="#c85a32" />
      <path d="M62 54 L78 54" stroke="#fffdf9" stroke-width="1.8" stroke-linecap="round" />
    </g>
  ),
  goggles: (
    <g fill="#7cc0d4" fill-opacity="0.8" stroke="#2d2a26" stroke-width="2">
      <rect x="46" y="46" width="20" height="12" rx="6" />
      <rect x="74" y="46" width="20" height="12" rx="6" />
      <path d="M66 52 H74" />
    </g>
  ),
  mask: (
    <g>
      <path d="M43 66 Q57 62 70 67 Q83 62 97 66 L96 76 Q83 80 70 74 Q57 80 44 76 Z" fill="#3d405b" />
      <path
        d="M51 71 Q57 74 63 71 M77 71 Q83 74 89 71"
        stroke="#dfe1ee"
        stroke-width="1.6"
        fill="none"
        stroke-linecap="round"
      />
    </g>
  ),
  chef: (
    <g fill="#fffdf9" stroke="#b9b09c" stroke-width="1.5">
      <path d="M50 36 C46 24, 57 18, 63 22 C67 15, 77 15, 80 22 C88 19, 95 26, 90 36 Z" />
      <rect x="51" y="34" width="38" height="7" rx="2.5" />
    </g>
  ),
  crown: (
    <g>
      <path
        d="M53 38 L56 24 L64 31 L70 21 L76 31 L84 24 L87 38 Z"
        fill="#f0b429"
        stroke="#8a5b00"
        stroke-width="1.5"
        stroke-linejoin="round"
      />
      <circle cx="70" cy="33" r="2" fill="#fffdf9" />
    </g>
  ),
  coffee: (
    <g transform="translate(96 82)">
      <path
        d="M2 8 Q2 2 10 2 Q18 2 18 8 L17 18 Q17 22 10 22 Q3 22 3 18 Z"
        fill="#9a4e2f"
        stroke="#5c2d1a"
        stroke-width="1.5"
      />
      <path d="M18 7 C23 7, 23 15, 17 15" fill="none" stroke="#5c2d1a" stroke-width="1.8" />
      <path
        class="tali-steam"
        d="M7 -1 Q9 -5 7 -8 M12 -1 Q14 -5 12 -8"
        stroke="#8d8576"
        stroke-width="1.4"
        fill="none"
        stroke-linecap="round"
      />
    </g>
  ),
  dumbbell: (
    <g transform="translate(18 88) rotate(-18)" fill="#2d2a26">
      <rect x="4" y="6" width="16" height="4" rx="2" fill="#78716c" />
      <rect x="0" y="2" width="5" height="12" rx="2" />
      <rect x="19" y="2" width="5" height="12" rx="2" />
    </g>
  ),
};

type Props = {
  mood: MascotMood;
  size?: number;
  name?: string;
  /** Solo para vistas previas: por defecto, el nivel y los accesorios de la persona. */
  level?: number;
  gear?: readonly MascotGear[];
};

/** Tali. Ilustración propia en SVG; el nivel añade brote, halo, marcas, anillo y dorado.
 * El widget Android repite estos trazos en `TaliBitmap.java`: si cambian aquí, cambiarlos allá. */
export function Mascot({ mood, size = 84, name = DEFAULT_MASCOT_NAME, level, gear }: Props) {
  const tali = useTali();
  const id = useId();
  const lvl = level ?? tali.state?.level ?? 1;
  const worn = gear ?? tali.worn;
  const resting = mood === 'rest' || mood === 'sleepy';
  const gold = lvl >= 6;
  const aura = gold ? '#f0b429' : resting ? '#3d405b' : '#4f6f52';
  const leaf = gold ? '#c99718' : '#5e8d68';

  return (
    <svg
      class={`mascot mascot-${mood}`}
      width={size}
      height={size}
      viewBox="0 0 140 132"
      role="img"
      aria-label={`${name}, ${LABEL[mood]}`}
    >
      <defs>
        <linearGradient id={`${id}-body`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color={gold ? '#fff4d4' : '#faf0e2'} />
          <stop offset="100%" stop-color={gold ? '#f0bd5e' : '#e7be96'} />
        </linearGradient>
      </defs>
      {lvl >= 3 && <circle class="tali-aura" cx="70" cy="76" r="46" fill={aura} opacity="0.2" />}
      {lvl >= 5 && (
        <circle
          class="tali-aura"
          cx="70"
          cy="76"
          r="54"
          fill="none"
          stroke={aura}
          stroke-width="2"
          stroke-dasharray="6 5"
          opacity="0.55"
        />
      )}
      {gold && (
        <g fill="#f0b429">
          <path d="M22 44 l2.4 4.8 4.8 2.4 -4.8 2.4 -2.4 4.8 -2.4 -4.8 -4.8 -2.4 4.8 -2.4z" />
          <path d="M118 48 l2 4 4 2 -4 2 -2 4 -2 -4 -4 -2 4 -2z" />
        </g>
      )}
      <ellipse cx="70" cy="117" rx="28" ry="5" fill="#2d2a26" opacity="0.14" />
      <g class="mascot-body">
        <path class="tali-ear" d="M49 48 C36 37, 32 25, 44 27 C52 28, 55 39, 53 47 Z" fill={leaf} />
        <path class="tali-ear tali-ear-r" d="M91 48 C104 37, 108 25, 96 27 C88 28, 85 39, 87 47 Z" fill={leaf} />
        {lvl >= 2 && (
          <g class="tali-sprout" fill={leaf}>
            <path d="M70 34 C70 22, 78 18, 84 22 C80 28, 74 30, 70 34 Z" />
            <path d="M70 34 C68 24, 60 22, 57 26 C62 30, 66 31, 70 34 Z" opacity="0.85" />
          </g>
        )}
        <path
          d="M70 35 C95 35, 108 56, 106 82 C104 102, 89 112, 70 112 C51 112, 36 102, 34 82 C32 56, 45 35, 70 35 Z"
          fill={`url(#${id}-body)`}
          stroke={gold ? '#b9770e' : '#c59a74'}
          stroke-width="1.8"
        />
        <ellipse cx="56" cy="49" rx="10" ry="4.5" fill="#fff" opacity="0.45" transform="rotate(-18 56 49)" />
        {lvl >= 4 && (
          <path
            d="M44 92 Q52 88 56 95 M96 92 Q88 88 84 95"
            stroke="#b97a48"
            stroke-width="2"
            stroke-linecap="round"
            fill="none"
            opacity="0.6"
          />
        )}
        {resting ? (
          <path
            d="M51 71 Q57 76 63 71 M77 71 Q83 76 89 71"
            stroke={INK}
            stroke-width="2.6"
            stroke-linecap="round"
            fill="none"
          />
        ) : (
          <g fill={INK}>
            <circle cx="57" cy="70" r="4.5" />
            <circle cx="83" cy="70" r="4.5" />
            <circle cx="58.5" cy="68.3" r="1.6" fill="#fff" />
            <circle cx="84.5" cy="68.3" r="1.6" fill="#fff" />
          </g>
        )}
        <path
          d={resting ? 'M64 84 Q70 87 76 84' : mood === 'swim' ? 'M64 82 Q70 86 76 82' : 'M62 81 Q70 89 78 81'}
          stroke={INK}
          stroke-width="2.4"
          stroke-linecap="round"
          fill="none"
        />
        <g fill="#e8927c" opacity="0.5">
          <ellipse cx="47" cy="79" rx="5.5" ry="3" />
          <ellipse cx="93" cy="79" rx="5.5" ry="3" />
        </g>
        {worn.length > 0 && (
          <g class="mascot-gear">
            {worn.map((g) => (
              <g key={g} data-gear={g}>
                {GEAR[g]}
              </g>
            ))}
          </g>
        )}
      </g>
    </svg>
  );
}
