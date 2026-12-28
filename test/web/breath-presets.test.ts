import { it, expect, beforeEach, describe } from 'vitest';
import {
  MAX_PRESETS,
  addPreset,
  deletePreset,
  loadPrefs,
  loadPresets,
  renamePreset,
  savePrefs,
} from '../../src/web/breath/presets';
import type { Phase } from '../../src/shared/breath/phases';

const samplePhases: Phase[] = [
  { type: 'inhale', ms: 4000 },
  { type: 'exhale', ms: 6000 },
];

beforeEach(() => {
  localStorage.clear();
});

describe('breath prefs migration', () => {
  it('migra sound booleano legado a soundscape y mantiene sound sincronizado al guardar', () => {
    localStorage.setItem('breath-prefs', JSON.stringify({ sound: true, haptics: true }));
    expect(loadPrefs()).toEqual({
      haptics: true,
      guide: true,
      sound: true,
      soundscape: 'oleaje',
      voice: 'no',
      learn: true,
    });

    localStorage.setItem('breath-prefs', JSON.stringify({ sound: false }));
    expect(loadPrefs().soundscape).toBe('silencio');

    savePrefs({ haptics: false, guide: false, sound: true, soundscape: 'campana', voice: 'toda', learn: false });
    expect(JSON.parse(localStorage.getItem('breath-prefs')!)).toEqual({
      haptics: false,
      guide: false,
      sound: true,
      soundscape: 'campana',
      voice: 'toda',
      learn: false,
    });
  });

  it('tolera JSON corrupto o soundscape desconocido', () => {
    localStorage.setItem('breath-prefs', '{invalido');
    expect(loadPrefs()).toEqual({
      haptics: false,
      guide: true,
      sound: false,
      soundscape: 'silencio',
      voice: 'no',
      learn: true,
    });

    localStorage.setItem('breath-prefs', JSON.stringify({ soundscape: 'trueno', sound: true }));
    expect(loadPrefs().soundscape).toBe('oleaje');

    localStorage.setItem('breath-prefs', JSON.stringify({ voice: 'grito', haptics: true }));
    expect(loadPrefs()).toMatchObject({ voice: 'no', haptics: true });
  });
});

describe('breath presets CRUD', () => {
  it('migra presets legados sin id, no renumera nombres y soporta renombrar y borrar', () => {
    localStorage.setItem(
      'breath-presets',
      JSON.stringify([
        { name: 'Mi ritmo 1', phases: JSON.stringify(samplePhases) },
        {
          name: 'Nocturno',
          phases: JSON.stringify([
            { type: 'inhale', ms: 4000 },
            { type: 'hold', ms: 4000 },
            { type: 'exhale', ms: 6000 },
          ]),
        },
      ]),
    );
    const loaded = loadPresets();
    expect(loaded).toHaveLength(2);
    expect(loaded[0].id).toBeTruthy();

    const added = addPreset(samplePhases, 'Pausa laboral');
    expect(added).toHaveLength(3);
    expect(added.map((p) => p.name)).toEqual(['Mi ritmo 1', 'Nocturno', 'Pausa laboral']);
    // Al persistir, los IDs legados se sustituyen por IDs estables persistidos.
    expect(added[0].id.startsWith('legacy-')).toBe(false);

    const renamed = renamePreset(added[1].id, '  Antes de dormir  ');
    expect(renamed[1].name).toBe('Antes de dormir');

    // Nombre vacío no borra ni altera.
    expect(renamePreset(added[1].id, '   ')[1].name).toBe('Antes de dormir');

    const afterDelete = deletePreset(added[0].id);
    expect(afterDelete.map((p) => p.name)).toEqual(['Antes de dormir', 'Pausa laboral']);
  });

  it('respeta el tope MAX_PRESETS = 6 sin sobrescribir en silencio', () => {
    for (let i = 1; i <= MAX_PRESETS; i++) {
      addPreset(samplePhases, `Ritmo ${i}`);
    }
    expect(loadPresets()).toHaveLength(MAX_PRESETS);
    const overflow = addPreset(samplePhases, 'Ritmo 7');
    expect(overflow).toHaveLength(MAX_PRESETS);
    expect(overflow.some((p) => p.name === 'Ritmo 7')).toBe(false);
    expect(overflow[0].name).toBe('Ritmo 1');
  });

  it('tolera JSON corrupto y omite entradas con fases inválidas', () => {
    localStorage.setItem('breath-presets', 'not-json');
    expect(loadPresets()).toEqual([]);

    localStorage.setItem(
      'breath-presets',
      JSON.stringify([
        { id: 'bad', name: 'Malo', phases: '[{"type":"inhale","ms":500},{"type":"exhale","ms":500}]' },
        { id: 'good', name: 'Bueno', phases: JSON.stringify(samplePhases) },
      ]),
    );
    expect(loadPresets().map((p) => p.id)).toEqual(['good']);
  });
});
