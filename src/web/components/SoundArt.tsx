/** Dibujo de cada sonido, generado: sin imágenes que descargar ni estilos en línea. */
const W = 390;
const H = 230;

/** Números fijos a partir de una semilla, revueltos: el dibujo no cambia entre pintadas ni forma franjas. */
const spread = (i: number, k: number) => {
  const x = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
};
const times = <T,>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));

const rain = times(70, (i) => {
  const len = 8 + spread(i, 211) * 20;
  return `M${(spread(i, 389) * W).toFixed(1)} ${(spread(i, 613) * H).toFixed(1)}l${(-len * 0.27).toFixed(1)} ${len.toFixed(1)}`;
}).join('');

const waves = times(7, (i) => {
  const y = 30 + i * 30;
  return `M-10 ${y}${'q25 -12 50 0t50 0'.repeat(5)}`;
});

const dots = (n: number, r: number) =>
  times(n, (i) => (
    <circle
      key={i}
      cx={(spread(i, 389) * W).toFixed(1)}
      cy={(spread(i, 613) * H).toFixed(1)}
      r={(r * (0.4 + spread(i, 211))).toFixed(1)}
      fill="currentColor"
    />
  ));

export function SoundArt({ id }: { id: string }) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {id === 'lluvia' && <path d={rain} stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none" />}
      {id === 'olas' &&
        waves.map((d, i) => (
          <path key={d} d={d} stroke="currentColor" stroke-width="2" fill="none" opacity={1 - i * 0.11} />
        ))}
      {id === 'ruido-rosa' && dots(110, 2)}
      {id === 'ruido-cafe' && dots(26, 6)}
    </svg>
  );
}
