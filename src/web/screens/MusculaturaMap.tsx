import type { MuscleGroup } from '../../shared/exercise-library';
import type { HeatLevel } from '../../shared/muscle-volume';
import { MuscleMapSvg } from '../components/BodyAnatomySvg';

export function BodyAnatomyMap({
  view,
  levels,
  selected,
  onSelect,
}: {
  view: 'both' | 'front' | 'back';
  levels: Record<MuscleGroup, HeatLevel>;
  selected: MuscleGroup;
  onSelect: (m: MuscleGroup) => void;
}) {
  return (
    <div class={`musc-stage${view === 'both' ? '' : ' single'}`}>
      {view !== 'back' && (
        <figure class="musc-figure">
          <MuscleMapSvg side="front" levels={levels} selected={selected} onSelect={onSelect} />
          <figcaption class="muted">Frente</figcaption>
        </figure>
      )}
      {view !== 'front' && (
        <figure class="musc-figure">
          <MuscleMapSvg side="back" levels={levels} selected={selected} onSelect={onSelect} />
          <figcaption class="muted">Espalda</figcaption>
        </figure>
      )}
    </div>
  );
}
