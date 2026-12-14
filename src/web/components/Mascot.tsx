export type MascotMood = 'happy' | 'swim' | 'rest' | 'hydrated' | 'sleepy' | 'strong' | 'celebrating';

const LABEL: Record<MascotMood, string> = {
  happy: 'contenta', swim: 'nadando', rest: 'descansando', hydrated: 'hidratada',
  sleepy: 'con sueño', strong: 'fuerte', celebrating: 'celebrando',
};

type Props = { mood: MascotMood; size?: number; name?: string };

/** La nutria (por defecto "Braza"). Ilustración propia en SVG; poses estáticas. */
export function Mascot({ mood, size = 84, name = 'Braza' }: Props) {
  const resting = mood === 'rest' || mood === 'sleepy';
  const cheerful = mood === 'happy' || mood === 'hydrated' || mood === 'strong' || mood === 'celebrating';
  const eyes = resting
    ? <g stroke="#102a33" stroke-width="2.4" stroke-linecap="round" fill="none">
        <path d="M33 44q4 3.5 8 0" /><path d="M59 44q4 3.5 8 0" />
      </g>
    : <g fill="#102a33"><circle cx="37" cy="44" r="3.4" /><circle cx="63" cy="44" r="3.4" />
        <circle cx="38.2" cy="42.8" r="1.1" fill="#fff" /><circle cx="64.2" cy="42.8" r="1.1" fill="#fff" /></g>;
  const mouth = cheerful
    ? <path d="M43 59q7 7 14 0" stroke="#102a33" stroke-width="2.2" stroke-linecap="round" fill="none" />
    : <path d="M45 59q5 3.5 10 0" stroke="#102a33" stroke-width="2.2" stroke-linecap="round" fill="none" />;
  return (
    <svg class={`mascot mascot-${mood}`} width={size} height={size} viewBox="0 0 100 100" role="img"
      aria-label={`${name}, ${LABEL[mood]}`}>
      <g class="mascot-body">
        <circle cx="24" cy="30" r="8" fill="#8a5a3c" /><circle cx="76" cy="30" r="8" fill="#8a5a3c" />
        <ellipse cx="50" cy="48" rx="31" ry="27" fill="#a8704a" />
        <ellipse cx="50" cy="58" rx="19" ry="14" fill="#f2dcc0" />
        <ellipse cx="50" cy="51" rx="6" ry="4.2" fill="#3a2418" />
        {eyes}
        {mouth}
        <g stroke="#f2dcc0" stroke-width="1.4" stroke-linecap="round">
          <path d="M34 55l-12-2" /><path d="M34 59l-11 3" /><path d="M66 55l12-2" /><path d="M66 59l11 3" />
        </g>
        {mood === 'happy' && <g fill="#f0b429"><path d="M82 12l2.2 5 5 2.2-5 2.2-2.2 5-2.2-5-5-2.2 5-2.2z" /></g>}
        {resting && <text x="76" y="20" font-size="14" font-weight="700" fill="#58727c">z</text>}
        {mood === 'sleepy' && <text x="86" y="11" font-size="10" font-weight="700" fill="#58727c">z</text>}
        {mood === 'hydrated' && <path d="M84 8q9 11 0 15q-9-4 0-15z" fill="#3b9fd1" />}
        {mood === 'strong' && (
          <g stroke="#3a2418" stroke-width="4" stroke-linecap="round">
            <path d="M16 72h68" /><path d="M16 64v16M84 64v16" stroke-width="7" />
          </g>
        )}
        {mood === 'celebrating' && (
          <g>
            <circle cx="14" cy="14" r="3" fill="#f0b429" /><circle cx="86" cy="12" r="3" fill="#3b9fd1" />
            <circle cx="50" cy="8" r="3" fill="#e2574c" /><circle cx="93" cy="44" r="2.5" fill="#f0b429" />
            <circle cx="7" cy="46" r="2.5" fill="#e2574c" />
          </g>
        )}
      </g>
      {!resting && mood !== 'strong' && (
        <g class="mascot-water" fill="none" stroke="#196b85" stroke-width="3" stroke-linecap="round">
          <path d="M6 82q9-9 18 0t18 0 18 0 18 0 16 0" />
          <path d="M14 92q9-7 18 0t18 0 18 0 14 0" opacity=".45" />
        </g>
      )}
    </svg>
  );
}
