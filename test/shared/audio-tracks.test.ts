import { expect, it } from 'vitest';
import { AUDIO_TRACKS, tracksOf } from '../../src/shared/audio-tracks';

it('cada pista tiene id y archivo propios, un nombre que la ruta acepta y duración', () => {
  expect(new Set(AUDIO_TRACKS.map((t) => t.id)).size).toBe(AUDIO_TRACKS.length);
  expect(new Set(AUDIO_TRACKS.map((t) => t.url)).size).toBe(AUDIO_TRACKS.length);
  for (const t of AUDIO_TRACKS) {
    // El mismo patrón que AUDIO_FILE_RE en src/worker/audio/routes.ts.
    expect(t.url).toMatch(/^\/audio\/[a-z0-9-]+-[a-f0-9]{8}\.m4a$/);
    expect(t.durationS).toBeGreaterThan(0);
  }
});

it('hay cuatro para dormir y dos para entrenar', () => {
  expect(tracksOf('sleep').map((t) => t.title)).toEqual(['Ruido rosa', 'Ruido café', 'Olas', 'Lluvia']);
  expect(tracksOf('workout').map((t) => t.title)).toEqual(['Amanecer', 'Marea']);
});
