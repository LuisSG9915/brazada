import { useId } from 'preact/hooks';
import type { Postcard } from '../../shared/postcards';

/** Dibujos propios de las postales. Sin imágenes que descargar ni estilos en línea. */
const INK = '#28221e';

function Tali({ x, y, s = 1, gear }: { x: number; y: number; s?: number; gear?: 'goggles' | 'band' }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-16-24C-27-38-12-43-7-27Z" fill="#5e8d68" />
      <path d="M16-24C27-38 12-43 7-27Z" fill="#5e8d68" />
      <path d="M-27 4C-27-36 27-36 27 4C27 29-27 29-27 4Z" fill="#f5dfc4" stroke={INK} stroke-width="2" />
      {gear === 'goggles' ? (
        <>
          <path d="M-25-3H25" stroke="#3d405b" stroke-width="3" />
          <g fill="#bfe3ec" stroke="#3d405b" stroke-width="2.5">
            <rect x="-19" y="-10" width="17" height="13" rx="6" />
            <rect x="2" y="-10" width="17" height="13" rx="6" />
          </g>
        </>
      ) : (
        <>
          <circle cx="-9" cy="-1" r="2.6" fill={INK} />
          <circle cx="9" cy="-1" r="2.6" fill={INK} />
        </>
      )}
      {gear === 'band' && <path d="M-24-12Q0-22 24-12L25-5Q0-15-25-5Z" fill="#c85a32" />}
      <path d="M-5 9Q0 14 5 9" fill="none" stroke={INK} stroke-width="2" stroke-linecap="round" />
    </g>
  );
}

function Sprout({ x, y, h }: { x: number; y: number; h: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d={`M0 0V${-h}`} stroke="#4f6f52" stroke-width="3" stroke-linecap="round" />
      <path
        d={`M0 ${-h * 0.55}C-14 ${-h * 0.6}-15 ${-h * 0.95}-12 ${-h}C-3 ${-h * 0.95} 0 ${-h * 0.8} 0 ${-h * 0.55}Z`}
        fill="#5e8d68"
      />
      <path
        d={`M0 ${-h * 0.75}C12 ${-h * 0.8} 14 ${-h * 1.1} 11 ${-h * 1.2}C3 ${-h * 1.12} 0 ${-h} 0 ${-h * 0.75}Z`}
        fill="#8fb392"
      />
    </g>
  );
}

/** Un brote por día anotado, en surcos de siete. */
function Garden({ days, h, sky }: { days: number; h: number; sky: string }) {
  const per = Math.min(days, 7);
  const gap = days < 7 ? 46 : 31;
  return (
    <>
      <rect width="320" height="200" fill={sky} />
      <path d={days > 7 ? 'M0 116H320V130H0ZM0 172H320V200H0Z' : 'M0 164H320V200H0Z'} fill="#9a6b4a" />
      {Array.from({ length: days }, (_, i) => (
        <Sprout
          key={i}
          x={160 - ((per - 1) * gap) / 2 + (i % 7) * gap}
          y={days > 7 ? (i < 7 ? 116 : 172) : 164}
          h={h + (((i % 7) * 5) % 3) * 5}
        />
      ))}
    </>
  );
}

type SeaColors = { sky: string; sun: string; water: string; deep: string; sunX?: number };
const Sea = ({ sky, sun, water, deep, sunX = 92 }: SeaColors) => (
  <>
    <rect width="320" height="200" fill={sky} />
    <circle cx={sunX} cy="92" r="34" fill={sun} />
    <path d="M0 96H320V200H0Z" fill={water} />
    <path
      d={`M${sunX - 30} 104h60M${sunX - 22} 114h44M${sunX - 12} 124h24`}
      stroke={sun}
      stroke-width="4"
      stroke-linecap="round"
      opacity=".85"
    />
    <path d="M0 152q20-12 40 0t40 0t40 0t40 0t40 0t40 0t40 0t40 0V200H0Z" fill={deep} />
    <Tali x={206} y={146} s={0.85} gear="goggles" />
    <path d="M160 160q23 12 46 1t48-1v40h-94Z" fill={deep} />
  </>
);

function Scene({ id }: { id: string }) {
  switch (id) {
    case 'first-meal':
      return (
        <>
          <rect width="320" height="200" fill="#dfece4" />
          <path d="M0 70H320V200H0Z" fill="#c85a32" />
          <path d="M0 84H320M0 188H320" stroke="#f2b892" stroke-width="4" />
          <ellipse cx="146" cy="138" rx="74" ry="40" fill="#fffdf9" />
          <ellipse cx="146" cy="136" rx="54" ry="27" fill="#efece3" />
          <path d="M110 136q8-22 34-18t34 14q-4 20-34 20t-34-16Z" fill="#fff6df" />
          <circle cx="140" cy="134" r="11" fill="#f0b429" />
          <path d="M164 146q16-12 24 0q-12 10-24 0Z" fill="#5e8d68" />
          <path d="M240 106h42v30q0 16-21 16t-21-16Z" fill="#3d405b" />
          <path d="M282 114q16 0 12 14t-14 10" stroke="#3d405b" stroke-width="5" fill="none" />
        </>
      );
    case 'first-workout':
      return (
        <>
          <rect width="320" height="200" fill="#fbe3cc" />
          <circle cx="170" cy="74" r="27" fill="#f0b429" />
          <path d="M0 118Q80 70 170 108T320 92V200H0Z" fill="#b9cdb0" />
          <path d="M0 146Q110 108 210 142T320 134V200H0Z" fill="#7fa07f" />
          <path
            d="M128 200Q150 166 196 156T226 138"
            stroke="#fbe9d2"
            stroke-width="15"
            fill="none"
            stroke-linecap="round"
          />
          <Tali x={92} y={142} s={1.05} gear="band" />
        </>
      );
    case 'workouts-10':
      return (
        <>
          <rect width="320" height="200" fill="#f2b892" />
          <path d="M0 150H320V200H0Z" fill="#a3441f" />
          <path d="M34 0V150M34 48H0" stroke="#e39c70" stroke-width="6" />
          <path d="M34 132H186" stroke="#3d405b" stroke-width="8" stroke-linecap="round" />
          <g fill="#3d405b">
            <rect x="48" y="90" width="18" height="84" rx="7" />
            <rect x="70" y="102" width="13" height="60" rx="6" />
            <rect x="154" y="90" width="18" height="84" rx="7" />
            <rect x="137" y="102" width="13" height="60" rx="6" />
          </g>
          <Tali x={246} y={149} s={1.08} gear="band" />
        </>
      );
    case 't:1k':
      return (
        <>
          <rect width="320" height="200" fill="#7fc9d8" />
          <path d="M0 0H320V38H0Z" fill="#dfece4" />
          <path d="M0 38H320" stroke="#4fa3c0" stroke-width="5" />
          {[78, 140].map((y) => (
            <g key={y}>
              <path d={`M0 ${y}H320`} stroke="#fffdf9" stroke-width="6" />
              <path d={`M0 ${y}H320`} stroke="#c85a32" stroke-width="6" stroke-dasharray="14 22" />
            </g>
          ))}
          <ellipse cx="128" cy="124" rx="44" ry="9" fill="#4fa3c0" opacity=".55" />
          <Tali x={128} y={108} s={0.95} gear="goggles" />
          <path d="M82 124q23 12 46 2t48-2v10q-46 12-94 0Z" fill="#7fc9d8" />
        </>
      );
    case 't:5k':
      return (
        <>
          <Sea sky="#f6c9a4" sun="#fff0cf" water="#3f93ae" deep="#196b85" />
          <path d="M196 96Q226 66 258 84T320 78V96H196Z" fill="#8fa88b" />
        </>
      );
    case 't:cozumel':
      // El dibujo va a la izquierda: a la derecha caen el sello y el matasellos.
      return (
        <>
          <Sea sky="#bfe3ec" sun="#fffdf9" water="#2f9e9b" deep="#1c7674" sunX={162} />
          <path d="M0 96H104Q56 70 0 82Z" fill="#f3e6c8" />
          <path d="M48 82Q42 58 54 40" stroke="#9a6b4a" stroke-width="5" fill="none" />
          <path
            d="M54 40q-26-8-34 10q18-10 34-10q-6-22-28-18q20 4 28 18q14-20 34-8q-20-2-34 8q24 0 28 18q-10-16-28-18Z"
            fill="#4f6f52"
          />
        </>
      );
    case 't:mancha':
      return (
        <>
          <Sea sky="#c9d3e3" sun="#f1ece2" water="#4a6d8c" deep="#2b4a66" sunX={168} />
          {/* Acantilado blanco */}
          <path d="M0 96V46l38-6 26 10 18-8 24 10v44Z" fill="#fffdf9" />
          <path d="M106 52l-24-10-18 8-26-10-38 6v-8l38-6 26 10 18-8 24 10Z" fill="#7fa07f" />
        </>
      );
    case 'streak-3':
      return <Garden days={3} h={48} sky="#f3e6c8" />;
    case 'streak-7':
      return <Garden days={7} h={62} sky="#dfe6ee" />;
    default:
      return <Garden days={14} h={38} sky="#cfe0cc" />;
  }
}

/** Sello con la cifra y matasellos con la fecha. */
function Stamp({ value, day, year }: { value: string; day: string; year: string }) {
  const mask = useId();
  const holes = [
    ...Array.from({ length: 6 }, (_, i) => [
      [248 + i * 11.2, 14],
      [248 + i * 11.2, 80],
    ]),
    ...Array.from({ length: 7 }, (_, i) => [
      [248, 14 + i * 11],
      [304, 14 + i * 11],
    ]),
  ].flat();
  return (
    <>
      <mask id={mask}>
        <rect width="320" height="200" fill="#fff" />
        {holes.map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="3" fill="#000" />
        ))}
      </mask>
      <rect x="248" y="14" width="56" height="66" fill="#fffdf9" mask={`url(#${mask})`} />
      <rect x="255" y="21" width="42" height="52" fill="#eaf0e6" />
      <text
        x="276"
        y={value.length > 2 ? 52 : 55}
        class="postal-stamp-value"
        font-size={value.length > 2 ? 15 : 25}
        text-anchor="middle"
      >
        {value}
      </text>
      <g fill="none" stroke="#3d405b" stroke-width="1.6" opacity=".82">
        <circle cx="236" cy="70" r="25" fill="#fffdf9" fill-opacity=".5" />
        <circle cx="236" cy="70" r="20.5" />
      </g>
      <g class="postal-stamp-date" text-anchor="middle">
        <text x="236" y="69" font-size="10">
          {day}
        </text>
        <text x="236" y="80" font-size="9">
          {year}
        </text>
      </g>
    </>
  );
}

export function PostcardArt({ card, stamp }: { card: Postcard; stamp?: string }) {
  return (
    <span class="postal-print">
      <svg viewBox="0 0 320 200" aria-hidden="true">
        <Scene id={card.id} />
        {stamp && <Stamp value={card.stamp} day={stamp.toUpperCase()} year={card.date.slice(0, 4)} />}
      </svg>
    </span>
  );
}
