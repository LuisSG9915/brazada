import { IconFlame } from './Icons';
import { isGentleMode } from '../gentle-mode';

/** Racha visible en Hoy. Con racha 0 no se muestra nada: perder la racha no se castiga. */
export function StreakBadge({ streak }: { streak: number }) {
  if (streak < 1 || isGentleMode()) return null;
  return (
    <a class="streak-badge" href="/progreso#racha" aria-label={`Racha: ${streak} ${streak === 1 ? 'día seguido' : 'días seguidos'}`}>
      <IconFlame size={16} />
      <span class="num">{streak}</span>
      <span>{streak === 1 ? 'día seguido' : 'días seguidos'}</span>
    </a>
  );
}
