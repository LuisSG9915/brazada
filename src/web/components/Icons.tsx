type IconProps = { size?: number; class?: string };

const svgProps = (size: number, cls?: string) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': 'true' as const,
  class: cls ? `ico ${cls}` : 'ico',
});

export function IconBack({ size = 20, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <path d="M15 18l-6-6 6-6" />
    </svg>
  );
}

export function IconChevronLeft({ size = 20, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <path d="M15 18l-6-6 6-6" />
    </svg>
  );
}

export function IconChevronRight({ size = 20, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <path d="M9 18l6-6-6-6" />
    </svg>
  );
}

export function IconUser({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-3.5 3.6-6 8-6s8 2.5 8 6" />
    </svg>
  );
}

export function IconPlus({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function IconUtensils({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <path d="M4 3v7a3 3 0 0 0 6 0V3M7 3v18M17 3v18M17 3c2.5 0 4 2.5 4 6s-1.5 5-4 5" />
    </svg>
  );
}

export function IconWave({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <path d="M2 10c2-2 4-2 6 0s4 2 6 0 4-2 6 0 2 1 2 1" />
      <path d="M2 15.5c2-2 4-2 6 0s4 2 6 0 4-2 6 0 2 1 2 1" />
    </svg>
  );
}

export function IconDrop({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <path d="M12 3s6 7.2 6 11a6 6 0 1 1-12 0c0-3.8 6-11 6-11z" />
    </svg>
  );
}

export function IconMoon({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />
    </svg>
  );
}

export function IconCamera({ size = 22, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <path d="M4 8h3l2-3h6l2 3h3a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z" />
      <circle cx="12" cy="14" r="3.5" />
    </svg>
  );
}

export function IconWifiOff({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <path d="M2 2l20 20" />
      <path d="M8.5 16.5a5 5 0 0 1 7 0" />
      <path d="M5 12.5a10 10 0 0 1 5.2-2.4M15.8 10.8A10 10 0 0 1 19 12.5" />
      <path d="M2 8.8a15 15 0 0 1 4.2-2.7M10.7 5.1A15 15 0 0 1 22 8.8" />
      <circle cx="12" cy="19.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconAlert({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v5" />
      <circle cx="12" cy="16.2" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconCheck({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <path d="M5 12.5l4.5 4.5L19 7" />
    </svg>
  );
}

export function IconSparkles({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z" />
      <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z" />
    </svg>
  );
}

export function IconRefresh({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4" />
      <path d="M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4" />
    </svg>
  );
}

export function IconPlay({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <polygon points="6 4 20 12 6 20 6 4" />
    </svg>
  );
}

export function IconHeart({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <path d="M12 20.5 4.2 12.8a4.9 4.9 0 0 1 7-6.9l.8.8.8-.8a4.9 4.9 0 0 1 7 6.9z" />
    </svg>
  );
}

export function IconPause({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <rect x="6" y="4" width="4" height="16" />
      <rect x="14" y="4" width="4" height="16" />
    </svg>
  );
}

export function IconSkipForward({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <polygon points="5 4 15 12 5 20 5 4" />
      <line x1="19" y1="5" x2="19" y2="19" />
    </svg>
  );
}

export function IconVolume({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M19 5a10 10 0 0 1 0 14" />
    </svg>
  );
}

export function IconVolumeOff({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <line x1="22" y1="9" x2="16" y2="15" />
      <line x1="16" y1="9" x2="22" y2="15" />
    </svg>
  );
}

export function IconHome({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <path d="M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6" />
    </svg>
  );
}

export function IconChart({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </svg>
  );
}

export function IconPill({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <rect x="2.5" y="8" width="19" height="8" rx="4" transform="rotate(-45 12 12)" />
      <path d="M9.2 9.2l5.6 5.6" />
    </svg>
  );
}

export function IconScale({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M7.5 11a4.5 4.5 0 0 1 9 0zM12 11l1.6-2.4" />
    </svg>
  );
}

export function IconFlame({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <path d="M12 3c1 3-3 4.5-3 8a3 3 0 0 0 6 0c0-1-.4-1.8-1-2.5 2.6 1.2 4 3.4 4 5.5a6 6 0 0 1-12 0c0-5 4-6.5 6-11z" />
    </svg>
  );
}

export function IconBarcode({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <path d="M4 6v12M8 6v12M11 6v12M15 6v12M17.5 6v12M20 6v12" />
    </svg>
  );
}

export function IconMic({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

export function IconCompass({ size = 18, class: cls }: IconProps = {}) {
  return (
    <svg {...svgProps(size, cls)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M15.5 8.5l-2 5-5 2 2-5z" />
    </svg>
  );
}
