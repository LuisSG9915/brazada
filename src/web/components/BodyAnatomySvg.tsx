import type { MuscleGroup } from '../../shared/exercise-library';
import type { HeatLevel } from '../../shared/muscle-volume';

const HEAD_PATH =
  'M 120 12 C 108 12, 105.5 21, 106 29 C 106.5 37, 110 44, 114.5 47.5 C 117 49.3, 118.5 49.8, 120 49.8 C 121.5 49.8, 123 49.3, 125.5 47.5 C 130 44, 133.5 37, 134 29 C 134.5 21, 132 12, 120 12 Z';
const EAR_LEFT = 'M 106.5 27.5 C 103.5 26.5, 103 31.5, 104.5 34.5 C 105.3 36, 106.5 35.8, 107.2 34.5';
const EAR_RIGHT = 'M 133.5 27.5 C 136.5 26.5 137 31.5 135.5 34.5 C 134.7 36 133.5 35.8 132.8 34.5';
const BODY_OUTLINE =
  'M 120 50 L 111.5 49 C 111.5 53.5, 111 56.5, 107.5 59 C 98 63, 83 65.5, 76.5 73 C 70.5 80, 68.5 92, 67 108 C 65.5 122, 62.5 134, 59.5 148 C 57 159, 55 166, 53.5 171 C 51.5 176, 52 184, 55.5 186.5 C 58.5 188.5, 62.5 185, 63.5 179 C 65 183, 68 182, 68.5 176 C 69 172, 68.5 168, 69 164 C 71.5 152, 74.5 139, 77.5 126 C 80 115, 82.5 106, 85 98 C 85.5 112, 87.5 125, 88.5 134 C 89 140, 86.5 148, 85.5 158 C 84 172, 83.5 187, 85.5 204 C 87 217, 88.5 224, 88.5 232 C 88 245, 87.5 256, 89.5 269 C 91.2 280, 92 289, 91.5 297 C 89.5 302, 85.5 308, 86.5 312.5 C 87.8 317.5, 100 318.5, 105.5 314.5 C 109 311.5, 108.5 305, 107 297 C 107 287, 109 276, 111.5 264 C 113.5 252, 113.5 241, 112 231 C 111 224, 112 214, 114 200 C 116 186, 117.5 175, 118.5 169 Q 119.3 167.5, 120 167.5 Q 120.7 167.5, 121.5 169 C 122.5 175, 124 186, 126 200 C 128 214, 129 224, 128 231 C 126.5 241, 126.5 252, 128.5 264 C 131 276, 133 287, 133 297 C 131.5 305, 131 311.5, 134.5 314.5 C 140 318.5, 152.2 317.5, 153.5 312.5 C 154.5 308, 150.5 302, 148.5 297 C 148 289, 148.8 280, 150.5 269 C 152.5 256, 152 245, 151.5 232 C 151.5 224, 153 217, 154.5 204 C 156.5 187, 156 172, 154.5 158 C 153.5 148, 151 140, 151.5 134 C 152.5 125, 154.5 112, 155 98 C 157.5 106, 160 115, 162.5 126 C 165.5 139, 168.5 152, 171 164 C 171.5 168, 171 172, 171.5 176 C 172 182, 175 183, 176.5 179 C 177.5 185, 181.5 188.5, 184.5 186.5 C 188 184, 188.5 176, 186.5 171 C 185 166, 183 159, 180.5 148 C 177.5 134, 174.5 122, 173 108 C 171.5 92, 169.5 80, 163.5 73 C 157 65.5, 142 63, 132.5 59 C 129 56.5, 128.5 53.5, 128.5 49 L 120 50 Z';

function onKeyActivate(e: KeyboardEvent, fn: () => void) {
  if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault();
    fn();
  }
}

export function MuscleMapSvg({
  side,
  levels,
  selected,
  onSelect,
}: {
  side: 'front' | 'back';
  levels: Record<MuscleGroup, HeatLevel>;
  selected: MuscleGroup;
  onSelect: (m: MuscleGroup) => void;
}) {
  const grp = (id: MuscleGroup, label: string) => ({
    class: 'muscle-group',
    role: 'button' as const,
    tabIndex: 0,
    'aria-pressed': selected === id,
    'aria-label': label,
    'data-muscle': id,
    'data-level': String(levels[id] ?? 0),
    onClick: () => onSelect(id),
    onKeyDown: (e: KeyboardEvent) => onKeyActivate(e, () => onSelect(id)),
  });

  if (side === 'front') {
    return (
      <svg
        class="anatomy-svg"
        viewBox="0 0 240 330"
        preserveAspectRatio="xMidYMid meet"
        role="group"
        aria-label="Mapa muscular vista frontal"
      >
        <path d={HEAD_PATH} class="body-outline" />
        <path d={EAR_LEFT} class="muscle-detail" />
        <path d={EAR_RIGHT} class="muscle-detail" />
        <path d={BODY_OUTLINE} class="body-outline" />

        <ellipse cx="99" cy="227" rx="8.5" ry="9.5" class="muscle-landmark" />
        <ellipse cx="141" cy="227" rx="8.5" ry="9.5" class="muscle-landmark" />
        <ellipse cx="99" cy="292" rx="7" ry="8" class="muscle-landmark" />
        <ellipse cx="141" cy="292" rx="7" ry="8" class="muscle-landmark" />

        <g {...grp('espalda', 'Espalda')}>
          <rect x="98" y="34" width="44" height="44" fill="transparent" />
          <path
            d="M 120 49.5 L 111.5 49.5 C 110.5 55, 108 59, 98 63 C 105 66.5, 114 67, 120 64.5 C 126 67, 135 66.5, 142 63 C 132 59, 129.5 55, 128.5 49.5 L 120 49.5 Z"
            class="muscle-shape"
          />
        </g>

        <g {...grp('hombro', 'Hombro')}>
          <rect x="58" y="56" width="44" height="44" fill="transparent" />
          <rect x="138" y="56" width="44" height="44" fill="transparent" />
          <path
            d="M 94 64 C 83 64.5, 74.5 70.5, 72 80.5 C 70.5 87, 73 93, 79 94.5 C 83.5 92.5, 86.5 84.5, 88 77 C 90.5 71, 93 67.5, 94 64 Z"
            class="muscle-shape"
          />
          <path
            d="M 146 64 C 157 64.5 165.5 70.5 168 80.5 C 169.5 87 167 93 161 94.5 C 156.5 92.5 153.5 84.5 152 77 C 149.5 71 147 67.5 146 64 Z"
            class="muscle-shape"
          />
        </g>

        <g {...grp('pecho', 'Pecho')}>
          <rect x="86" y="61" width="68" height="44" fill="transparent" />
          <path
            d="M 118.5 70.5 C 109.5 68.5, 95 69.5, 89.5 76.5 C 87.5 84.5, 91.5 94, 104.5 95.5 C 113 96.2, 118.2 92, 118.5 86 Z"
            class="muscle-shape"
          />
          <path
            d="M 121.5 70.5 C 130.5 68.5 145 69.5 150.5 76.5 C 152.5 84.5 148.5 94 135.5 95.5 C 127 96.2 121.8 92 121.5 86 Z"
            class="muscle-shape"
          />
        </g>

        <g {...grp('brazo', 'Brazo')}>
          <rect x="52" y="92" width="44" height="74" fill="transparent" />
          <rect x="144" y="92" width="44" height="74" fill="transparent" />
          <path
            d="M 82 95.5 C 76.5 97, 71.5 103.5, 70 113 C 69 120, 71.5 126, 75.5 126.5 C 79.5 123.5, 82 115, 83.5 106.5 C 84.5 101, 84 97, 82 95.5 Z"
            class="muscle-shape"
          />
          <path
            d="M 158 95.5 C 163.5 97 168.5 103.5 170 113 C 171 120 168.5 126 164.5 126.5 C 160.5 123.5 158 115 156.5 106.5 C 155.5 101 156 97 158 95.5 Z"
            class="muscle-shape"
          />
          <path
            d="M 70.5 130 C 66.5 135, 63.5 144, 61.5 154 C 60.5 158.5, 62.5 162, 65 161.5 C 68.5 155, 71.5 144, 73.5 134 C 74 131.5, 72.5 129.5, 70.5 130 Z"
            class="muscle-shape"
          />
          <path
            d="M 169.5 130 C 173.5 135 176.5 144 178.5 154 C 179.5 158.5 177.5 162 175 161.5 C 171.5 155 168.5 144 166.5 134 C 166 131.5 167.5 129.5 169.5 130 Z"
            class="muscle-shape"
          />
        </g>

        <g {...grp('core', 'Core')}>
          <rect x="88" y="96" width="64" height="64" fill="transparent" />
          <path
            d="M 118.2 99 C 110.5 99, 103.5 100.5, 101.5 104.5 C 99.5 113, 101 126, 103.5 139 C 105.5 149.5, 111 157, 118.2 158.5 Z"
            class="muscle-shape"
          />
          <path
            d="M 121.8 99 C 129.5 99 136.5 100.5 138.5 104.5 C 140.5 113 139 126 136.5 139 C 134.5 149.5 129 157 121.8 158.5 Z"
            class="muscle-shape"
          />
          <path
            d="M 91 96.5 C 94.5 102, 96.5 114, 96.5 127 C 96.5 137, 94.5 144.5, 92 147.5 C 89.5 141, 89 129, 89.5 114 C 90 105, 90.2 99, 91 96.5 Z"
            class="muscle-shape"
          />
          <path
            d="M 149 96.5 C 145.5 102 143.5 114 143.5 127 C 143.5 137 145.5 144.5 148 147.5 C 150.5 141 151 129 150.5 114 C 150 105 149.8 99 149 96.5 Z"
            class="muscle-shape"
          />
          <path
            d="M 103 114 H 117 M 123 114 H 137 M 103 128 H 117 M 123 128 H 137 M 105 142 H 117 M 123 142 H 135"
            class="muscle-detail"
          />
        </g>

        <g {...grp('pierna', 'Pierna')}>
          <rect x="76" y="162" width="44" height="122" fill="transparent" />
          <rect x="120" y="162" width="44" height="122" fill="transparent" />
          <path
            d="M 94 166 C 88.5 174, 87 187, 88.5 202 C 90 212, 93.5 217, 98.5 217.5 C 104.5 216, 108.5 205, 110.5 190 C 112 178, 108.5 169, 101.5 165.5 C 98.5 164.5, 95.8 164.8, 94 166 Z"
            class="muscle-shape"
          />
          <path
            d="M 146 166 C 151.5 174 153 187 151.5 202 C 150 212 146.5 217 141.5 217.5 C 135.5 216 131.5 205 129.5 190 C 128 178 131.5 169 138.5 165.5 C 141.5 164.5 144.2 164.8 146 166 Z"
            class="muscle-shape"
          />
          <path
            d="M 93 241 C 91.5 251, 92 264, 94.5 276 C 96.5 280, 100.5 280.5, 102.5 276 C 105.5 266, 107 252, 105.5 241 C 103.5 237, 95 237, 93 241 Z"
            class="muscle-shape"
          />
          <path
            d="M 147 241 C 148.5 251 148 264 145.5 276 C 143.5 280 139.5 280.5 137.5 276 C 134.5 266 133 252 134.5 241 C 136.5 237 145 237 147 241 Z"
            class="muscle-shape"
          />
          <path d="M 99 175 C 97 188, 97 200, 99 210 M 141 175 C 143 188, 143 200, 141 210" class="muscle-detail" />
        </g>
      </svg>
    );
  }

  return (
    <svg
      class="anatomy-svg"
      viewBox="0 0 240 330"
      preserveAspectRatio="xMidYMid meet"
      role="group"
      aria-label="Mapa muscular vista posterior"
    >
      <path d={HEAD_PATH} class="body-outline" />
      <path d={EAR_LEFT} class="muscle-detail" />
      <path d={EAR_RIGHT} class="muscle-detail" />
      <path d={BODY_OUTLINE} class="body-outline" />

      <ellipse cx="99" cy="292" rx="7" ry="8" class="muscle-landmark" />
      <ellipse cx="141" cy="292" rx="7" ry="8" class="muscle-landmark" />

      <g {...grp('espalda', 'Espalda')}>
        <rect x="86" y="48" width="68" height="106" fill="transparent" />
        <path
          d="M 120 49.5 L 111.5 49.5 C 110 56, 106 61, 96 65 C 102 74, 110 86, 116.5 96 Q 118.2 98.5, 120 98.5 Q 121.8 98.5, 123.5 96 C 130 86, 138 74, 144 65 C 134 61, 130 56, 128.5 49.5 L 120 49.5 Z"
          class="muscle-shape"
        />
        <path
          d="M 93 78 C 86.5 85, 86 98, 88.5 113 C 90.5 123, 96 128, 104 128 C 111 124, 116 113, 117.5 101 C 113 94, 105 84, 97 77.5 Z"
          class="muscle-shape"
        />
        <path
          d="M 147 78 C 153.5 85 154 98 151.5 113 C 149.5 123 144 128 136 128 C 129 124 124 113 122.5 101 C 127 94 135 84 143 77.5 Z"
          class="muscle-shape"
        />
        <path
          d="M 120 126.5 C 112 126.5, 102.5 128, 97.5 132 C 94.5 137.5, 95 145, 99.5 149 C 105 152, 113.5 152.5, 120 150.5 C 126.5 152.5, 135 152, 140.5 149 C 145 145, 145.5 137.5, 142.5 132 C 137.5 128, 128 126.5, 120 126.5 Z"
          class="muscle-shape"
        />
        <path
          d="M 120 56 V 150 M 102 82 C 107 88, 108 98, 104 106 M 138 82 C 133 88, 132 98, 136 106"
          class="muscle-detail"
        />
      </g>

      <g {...grp('hombro', 'Hombro')}>
        <rect x="58" y="56" width="44" height="44" fill="transparent" />
        <rect x="138" y="56" width="44" height="44" fill="transparent" />
        <path
          d="M 94 64 C 83 64.5, 74.5 70.5, 72 80.5 C 70.5 87, 73 93, 79 94.5 C 83.5 92.5, 86.5 84.5, 88 77 C 90.5 71, 93 67.5, 94 64 Z"
          class="muscle-shape"
        />
        <path
          d="M 146 64 C 157 64.5 165.5 70.5 168 80.5 C 169.5 87 167 93 161 94.5 C 156.5 92.5 153.5 84.5 152 77 C 149.5 71 147 67.5 146 64 Z"
          class="muscle-shape"
        />
      </g>

      <g {...grp('brazo', 'Brazo')}>
        <rect x="52" y="92" width="44" height="74" fill="transparent" />
        <rect x="144" y="92" width="44" height="74" fill="transparent" />
        <path
          d="M 82 96 C 75.5 98, 71 105.5, 69.5 115 C 68.5 122, 71.5 127, 75.5 127 C 79.5 123.5, 82.5 114, 83.5 105 C 84 100, 83.5 97, 82 96 Z"
          class="muscle-shape"
        />
        <path
          d="M 158 96 C 164.5 98 169 105.5 170.5 115 C 171.5 122 168.5 127 164.5 127 C 160.5 123.5 157.5 114 156.5 105 C 156 100 156.5 97 158 96 Z"
          class="muscle-shape"
        />
        <path
          d="M 70.5 130 C 66.5 135, 63.5 144, 61.5 154 C 60.5 158.5, 62.5 162, 65 161.5 C 68.5 155, 71.5 144, 73.5 134 C 74 131.5, 72.5 129.5, 70.5 130 Z"
          class="muscle-shape"
        />
        <path
          d="M 169.5 130 C 173.5 135 176.5 144 178.5 154 C 179.5 158.5 177.5 162 175 161.5 C 171.5 155 168.5 144 166.5 134 C 166 131.5 167.5 129.5 169.5 130 Z"
          class="muscle-shape"
        />
      </g>

      <g {...grp('gluteo', 'Glúteo')}>
        <rect x="86" y="148" width="68" height="44" fill="transparent" />
        <path
          d="M 118 153 C 107 151.5, 92.5 153, 88.5 162.5 C 86 171, 89.5 182.5, 102 184 C 111 185, 117 179.5, 118 172 Z"
          class="muscle-shape"
        />
        <path
          d="M 122 153 C 133 151.5 147.5 153 151.5 162.5 C 154 171 150.5 182.5 138 184 C 129 185 123 179.5 122 172 Z"
          class="muscle-shape"
        />
      </g>

      <g {...grp('pierna', 'Pierna')}>
        <rect x="76" y="184" width="44" height="96" fill="transparent" />
        <rect x="120" y="184" width="44" height="96" fill="transparent" />
        <path
          d="M 90.5 187.5 C 87.5 196, 87.5 208, 90.5 218 C 93 224.5, 98.5 225, 103.5 221 C 108 216, 111 204, 111.5 191 C 109.5 186.5, 96 184.5, 90.5 187.5 Z"
          class="muscle-shape"
        />
        <path
          d="M 149.5 187.5 C 152.5 196 152.5 208 149.5 218 C 147 224.5 141.5 225 136.5 221 C 132 216 129 204 128.5 191 C 130.5 186.5 144 184.5 149.5 187.5 Z"
          class="muscle-shape"
        />
        <path
          d="M 93 236 C 89.5 243, 89.5 256, 93 267 C 96 274, 101.5 274, 104.5 267 C 108.5 257, 109.5 243, 105 236 C 102 232, 95.5 232, 93 236 Z"
          class="muscle-shape"
        />
        <path
          d="M 147 236 C 150.5 243 150.5 256 147 267 C 144 274 138.5 274 135.5 267 C 131.5 257 130.5 243 135 236 C 138 232 144.5 232 147 236 Z"
          class="muscle-shape"
        />
      </g>
    </svg>
  );
}

export const PAIN_FRONT_ZONES = [
  'cuello',
  'hombro_izq',
  'hombro_der',
  'codo_izq',
  'codo_der',
  'muneca_izq',
  'muneca_der',
  'cadera_izq',
  'cadera_der',
  'rodilla_izq',
  'rodilla_der',
  'tobillo_izq',
  'tobillo_der',
] as const;
export const PAIN_BACK_ZONES = [
  'cuello',
  'hombro_izq',
  'hombro_der',
  'espalda_baja',
  'pantorrilla_izq',
  'pantorrilla_der',
  'tobillo_izq',
  'tobillo_der',
] as const;

export function PainAnatomySvg({
  side,
  selectedZones,
  onToggle,
}: {
  side: 'front' | 'back';
  selectedZones: string[];
  onToggle: (zoneId: string) => void;
}) {
  const has = (id: string) => selectedZones.includes(id);
  const zone = (id: string, label: string) => ({
    class: 'muscle-zone',
    role: 'checkbox' as const,
    tabIndex: 0,
    'aria-checked': has(id),
    'aria-label': `Mapa: ${label}`,
    'data-zone': id,
    onClick: () => onToggle(id),
    onKeyDown: (e: KeyboardEvent) => onKeyActivate(e, () => onToggle(id)),
  });

  if (side === 'front') {
    return (
      <svg
        class="anatomy-svg"
        viewBox="0 0 240 330"
        preserveAspectRatio="xMidYMid meet"
        role="group"
        aria-label="Mapa corporal vista frontal"
      >
        <path d={HEAD_PATH} class="body-outline" />
        <path d={EAR_LEFT} class="muscle-detail" />
        <path d={EAR_RIGHT} class="muscle-detail" />
        <path d={BODY_OUTLINE} class="body-outline" />

        {/* Non-interactive sculpted muscles */}
        <path
          d="M 118.5 70.5 C 109.5 68.5, 95 69.5, 89.5 76.5 C 87.5 84.5, 91.5 94, 104.5 95.5 C 113 96.2, 118.2 92, 118.5 86 Z"
          class="muscle-belly"
        />
        <path
          d="M 121.5 70.5 C 130.5 68.5 145 69.5 150.5 76.5 C 152.5 84.5 148.5 94 135.5 95.5 C 127 96.2 121.8 92 121.5 86 Z"
          class="muscle-belly"
        />
        <path
          d="M 82 95.5 C 76.5 97, 71.5 103.5, 70 113 C 69 120, 71.5 126, 75.5 126.5 C 79.5 123.5, 82 115, 83.5 106.5 C 84.5 101, 84 97, 82 95.5 Z"
          class="muscle-belly"
        />
        <path
          d="M 158 95.5 C 163.5 97 168.5 103.5 170 113 C 171 120 168.5 126 164.5 126.5 C 160.5 123.5 158 115 156.5 106.5 C 155.5 101 156 97 158 95.5 Z"
          class="muscle-belly"
        />
        <path
          d="M 70.5 130 C 66.5 135, 63.5 144, 61.5 154 C 60.5 158.5, 62.5 162, 65 161.5 C 68.5 155, 71.5 144, 73.5 134 C 74 131.5, 72.5 129.5, 70.5 130 Z"
          class="muscle-belly"
        />
        <path
          d="M 169.5 130 C 173.5 135 176.5 144 178.5 154 C 179.5 158.5 177.5 162 175 161.5 C 171.5 155 168.5 144 166.5 134 C 166 131.5 167.5 129.5 169.5 130 Z"
          class="muscle-belly"
        />
        <path
          d="M 118.2 99 C 110.5 99, 103.5 100.5, 101.5 104.5 C 99.5 113, 101 126, 103.5 139 C 105.5 149.5, 111 157, 118.2 158.5 Z"
          class="muscle-belly"
        />
        <path
          d="M 121.8 99 C 129.5 99 136.5 100.5 138.5 104.5 C 140.5 113 139 126 136.5 139 C 134.5 149.5 129 157 121.8 158.5 Z"
          class="muscle-belly"
        />
        <path
          d="M 91 96.5 C 94.5 102, 96.5 114, 96.5 127 C 96.5 137, 94.5 144.5, 92 147.5 C 89.5 141, 89 129, 89.5 114 C 90 105, 90.2 99, 91 96.5 Z"
          class="muscle-belly"
        />
        <path
          d="M 149 96.5 C 145.5 102 143.5 114 143.5 127 C 143.5 137 145.5 144.5 148 147.5 C 150.5 141 151 129 150.5 114 C 150 105 149.8 99 149 96.5 Z"
          class="muscle-belly"
        />
        <path
          d="M 94 166 C 88.5 174, 87 187, 88.5 202 C 90 212, 93.5 217, 98.5 217.5 C 104.5 216, 108.5 205, 110.5 190 C 112 178, 108.5 169, 101.5 165.5 C 98.5 164.5, 95.8 164.8, 94 166 Z"
          class="muscle-belly"
        />
        <path
          d="M 146 166 C 151.5 174 153 187 151.5 202 C 150 212 146.5 217 141.5 217.5 C 135.5 216 131.5 205 129.5 190 C 128 178 131.5 169 138.5 165.5 C 141.5 164.5 144.2 164.8 146 166 Z"
          class="muscle-belly"
        />
        <path
          d="M 93 241 C 91.5 251, 92 264, 94.5 276 C 96.5 280, 100.5 280.5, 102.5 276 C 105.5 266, 107 252, 105.5 241 C 103.5 237, 95 237, 93 241 Z"
          class="muscle-belly"
        />
        <path
          d="M 147 241 C 148.5 251 148 264 145.5 276 C 143.5 280 139.5 280.5 137.5 276 C 134.5 266 133 252 134.5 241 C 136.5 237 145 237 147 241 Z"
          class="muscle-belly"
        />
        <path
          d="M 103 114 H 117 M 123 114 H 137 M 103 128 H 117 M 123 128 H 137 M 105 142 H 117 M 123 142 H 135 M 99 175 C 97 188, 97 200, 99 210 M 141 175 C 143 188, 143 200, 141 210"
          class="muscle-detail"
        />

        <g {...zone('cuello', 'Cuello')}>
          <rect x="98" y="38" width="44" height="44" fill="transparent" />
          <ellipse cx="120" cy="58" rx="20" ry="13" class="muscle-halo" />
          <path
            d="M 120 49.5 L 111.5 49.5 C 110.5 55, 108 59, 98 63 C 105 66.5, 114 67, 120 64.5 C 126 67, 135 66.5, 142 63 C 132 59, 129.5 55, 128.5 49.5 L 120 49.5 Z"
            class="muscle-shape"
          />
        </g>
        <g {...zone('hombro_der', 'Hombro der.')}>
          <rect x="58" y="56" width="44" height="44" fill="transparent" />
          <circle cx="81" cy="79" r="18" class="muscle-halo" />
          <path
            d="M 94 64 C 83 64.5, 74.5 70.5, 72 80.5 C 70.5 87, 73 93, 79 94.5 C 83.5 92.5, 86.5 84.5, 88 77 C 90.5 71, 93 67.5, 94 64 Z"
            class="muscle-shape"
          />
        </g>
        <g {...zone('hombro_izq', 'Hombro izq.')}>
          <rect x="138" y="56" width="44" height="44" fill="transparent" />
          <circle cx="159" cy="79" r="18" class="muscle-halo" />
          <path
            d="M 146 64 C 157 64.5 165.5 70.5 168 80.5 C 169.5 87 167 93 161 94.5 C 156.5 92.5 153.5 84.5 152 77 C 149.5 71 147 67.5 146 64 Z"
            class="muscle-shape"
          />
        </g>
        <g {...zone('codo_der', 'Codo der.')}>
          <rect x="51" y="108" width="44" height="40" fill="transparent" />
          <circle cx="73" cy="128" r="13" class="muscle-halo" />
          <ellipse cx="73" cy="128" rx="7" ry="8" class="muscle-shape" />
        </g>
        <g {...zone('codo_izq', 'Codo izq.')}>
          <rect x="145" y="108" width="44" height="40" fill="transparent" />
          <circle cx="167" cy="128" r="13" class="muscle-halo" />
          <ellipse cx="167" cy="128" rx="7" ry="8" class="muscle-shape" />
        </g>
        <g {...zone('muneca_der', 'Muñeca der.')}>
          <rect x="39" y="148" width="44" height="40" fill="transparent" />
          <circle cx="61" cy="168" r="12" class="muscle-halo" />
          <ellipse cx="61" cy="168" rx="6" ry="6" class="muscle-shape" />
        </g>
        <g {...zone('muneca_izq', 'Muñeca izq.')}>
          <rect x="157" y="148" width="44" height="40" fill="transparent" />
          <circle cx="179" cy="168" r="12" class="muscle-halo" />
          <ellipse cx="179" cy="168" rx="6" ry="6" class="muscle-shape" />
        </g>
        <g {...zone('cadera_der', 'Cadera der.')}>
          <rect x="78" y="142" width="44" height="40" fill="transparent" />
          <circle cx="100" cy="162" r="14" class="muscle-halo" />
          <ellipse cx="100" cy="162" rx="9" ry="8" class="muscle-shape" />
        </g>
        <g {...zone('cadera_izq', 'Cadera izq.')}>
          <rect x="118" y="142" width="44" height="40" fill="transparent" />
          <circle cx="140" cy="162" r="14" class="muscle-halo" />
          <ellipse cx="140" cy="162" rx="9" ry="8" class="muscle-shape" />
        </g>
        <g {...zone('rodilla_der', 'Rodilla der.')}>
          <rect x="76" y="206" width="44" height="44" fill="transparent" />
          <circle cx="99" cy="227" r="15" class="muscle-halo" />
          <ellipse cx="99" cy="227" rx="8.5" ry="9.5" class="muscle-shape" />
        </g>
        <g {...zone('rodilla_izq', 'Rodilla izq.')}>
          <rect x="120" y="206" width="44" height="44" fill="transparent" />
          <circle cx="141" cy="227" r="15" class="muscle-halo" />
          <ellipse cx="141" cy="227" rx="8.5" ry="9.5" class="muscle-shape" />
        </g>
        <g {...zone('tobillo_der', 'Tobillo der.')}>
          <rect x="76" y="274" width="44" height="44" fill="transparent" />
          <circle cx="99" cy="292" r="13" class="muscle-halo" />
          <ellipse cx="99" cy="292" rx="7" ry="8" class="muscle-shape" />
        </g>
        <g {...zone('tobillo_izq', 'Tobillo izq.')}>
          <rect x="120" y="274" width="44" height="44" fill="transparent" />
          <circle cx="141" cy="292" r="13" class="muscle-halo" />
          <ellipse cx="141" cy="292" rx="7" ry="8" class="muscle-shape" />
        </g>
      </svg>
    );
  }

  return (
    <svg
      class="anatomy-svg"
      viewBox="0 0 240 330"
      preserveAspectRatio="xMidYMid meet"
      role="group"
      aria-label="Mapa corporal vista posterior"
    >
      <path d={HEAD_PATH} class="body-outline" />
      <path d={EAR_LEFT} class="muscle-detail" />
      <path d={EAR_RIGHT} class="muscle-detail" />
      <path d={BODY_OUTLINE} class="body-outline" />

      <path
        d="M 93 78 C 86.5 85, 86 98, 88.5 113 C 90.5 123, 96 128, 104 128 C 111 124, 116 113, 117.5 101 C 113 94, 105 84, 97 77.5 Z"
        class="muscle-belly"
      />
      <path
        d="M 147 78 C 153.5 85 154 98 151.5 113 C 149.5 123 144 128 136 128 C 129 124 124 113 122.5 101 C 127 94 135 84 143 77.5 Z"
        class="muscle-belly"
      />
      <path
        d="M 82 96 C 75.5 98, 71 105.5, 69.5 115 C 68.5 122, 71.5 127, 75.5 127 C 79.5 123.5, 82.5 114, 83.5 105 C 84 100, 83.5 97, 82 96 Z"
        class="muscle-belly"
      />
      <path
        d="M 158 96 C 164.5 98 169 105.5 170.5 115 C 171.5 122 168.5 127 164.5 127 C 160.5 123.5 157.5 114 156.5 105 C 156 100 156.5 97 158 96 Z"
        class="muscle-belly"
      />
      <path
        d="M 70.5 130 C 66.5 135, 63.5 144, 61.5 154 C 60.5 158.5, 62.5 162, 65 161.5 C 68.5 155, 71.5 144, 73.5 134 C 74 131.5, 72.5 129.5, 70.5 130 Z"
        class="muscle-belly"
      />
      <path
        d="M 169.5 130 C 173.5 135 176.5 144 178.5 154 C 179.5 158.5 177.5 162 175 161.5 C 171.5 155 168.5 144 166.5 134 C 166 131.5 167.5 129.5 169.5 130 Z"
        class="muscle-belly"
      />
      <path
        d="M 118 153 C 107 151.5, 92.5 153, 88.5 162.5 C 86 171, 89.5 182.5, 102 184 C 111 185, 117 179.5, 118 172 Z"
        class="muscle-belly"
      />
      <path
        d="M 122 153 C 133 151.5 147.5 153 151.5 162.5 C 154 171 150.5 182.5 138 184 C 129 185 123 179.5 122 172 Z"
        class="muscle-belly"
      />
      <path
        d="M 90.5 187.5 C 87.5 196, 87.5 208, 90.5 218 C 93 224.5, 98.5 225, 103.5 221 C 108 216, 111 204, 111.5 191 C 109.5 186.5, 96 184.5, 90.5 187.5 Z"
        class="muscle-belly"
      />
      <path
        d="M 149.5 187.5 C 152.5 196 152.5 208 149.5 218 C 147 224.5 141.5 225 136.5 221 C 132 216 129 204 128.5 191 C 130.5 186.5 144 184.5 149.5 187.5 Z"
        class="muscle-belly"
      />
      <path
        d="M 120 56 V 150 M 102 82 C 107 88, 108 98, 104 106 M 138 82 C 133 88, 132 98, 136 106"
        class="muscle-detail"
      />

      <g {...zone('cuello', 'Cuello')}>
        <rect x="98" y="38" width="44" height="44" fill="transparent" />
        <ellipse cx="120" cy="70" rx="20" ry="20" class="muscle-halo" />
        <path
          d="M 120 49.5 L 111.5 49.5 C 110 56, 106 61, 96 65 C 102 74, 110 86, 116.5 96 Q 118.2 98.5, 120 98.5 Q 121.8 98.5, 123.5 96 C 130 86, 138 74, 144 65 C 134 61, 130 56, 128.5 49.5 L 120 49.5 Z"
          class="muscle-shape"
        />
      </g>
      <g {...zone('hombro_izq', 'Hombro izq.')}>
        <rect x="58" y="56" width="44" height="44" fill="transparent" />
        <circle cx="81" cy="79" r="18" class="muscle-halo" />
        <path
          d="M 94 64 C 83 64.5, 74.5 70.5, 72 80.5 C 70.5 87, 73 93, 79 94.5 C 83.5 92.5, 86.5 84.5, 88 77 C 90.5 71, 93 67.5, 94 64 Z"
          class="muscle-shape"
        />
      </g>
      <g {...zone('hombro_der', 'Hombro der.')}>
        <rect x="138" y="56" width="44" height="44" fill="transparent" />
        <circle cx="159" cy="79" r="18" class="muscle-halo" />
        <path
          d="M 146 64 C 157 64.5 165.5 70.5 168 80.5 C 169.5 87 167 93 161 94.5 C 156.5 92.5 153.5 84.5 152 77 C 149.5 71 147 67.5 146 64 Z"
          class="muscle-shape"
        />
      </g>
      <g {...zone('espalda_baja', 'Espalda baja')}>
        <rect x="92" y="118" width="56" height="44" fill="transparent" />
        <ellipse cx="120" cy="139" rx="26" ry="16" class="muscle-halo" />
        <path
          d="M 120 126.5 C 112 126.5, 102.5 128, 97.5 132 C 94.5 137.5, 95 145, 99.5 149 C 105 152, 113.5 152.5, 120 150.5 C 126.5 152.5, 135 152, 140.5 149 C 145 145, 145.5 137.5, 142.5 132 C 137.5 128, 128 126.5, 120 126.5 Z"
          class="muscle-shape"
        />
      </g>
      <g {...zone('pantorrilla_izq', 'Pantorrilla izq.')}>
        <rect x="76" y="232" width="44" height="44" fill="transparent" />
        <ellipse cx="99" cy="253" rx="14" ry="20" class="muscle-halo" />
        <path
          d="M 93 236 C 89.5 243, 89.5 256, 93 267 C 96 274, 101.5 274, 104.5 267 C 108.5 257, 109.5 243, 105 236 C 102 232, 95.5 232, 93 236 Z"
          class="muscle-shape"
        />
      </g>
      <g {...zone('pantorrilla_der', 'Pantorrilla der.')}>
        <rect x="120" y="232" width="44" height="44" fill="transparent" />
        <ellipse cx="141" cy="253" rx="14" ry="20" class="muscle-halo" />
        <path
          d="M 147 236 C 150.5 243 150.5 256 147 267 C 144 274 138.5 274 135.5 267 C 131.5 257 130.5 243 135 236 C 138 232 144.5 232 147 236 Z"
          class="muscle-shape"
        />
      </g>
      <g {...zone('tobillo_izq', 'Tobillo izq.')}>
        <rect x="76" y="274" width="44" height="44" fill="transparent" />
        <circle cx="99" cy="292" r="13" class="muscle-halo" />
        <ellipse cx="99" cy="292" rx="7" ry="8" class="muscle-shape" />
      </g>
      <g {...zone('tobillo_der', 'Tobillo der.')}>
        <rect x="120" y="274" width="44" height="44" fill="transparent" />
        <circle cx="141" cy="292" r="13" class="muscle-halo" />
        <ellipse cx="141" cy="292" rx="7" ry="8" class="muscle-shape" />
      </g>
    </svg>
  );
}
