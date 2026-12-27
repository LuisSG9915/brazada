import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import {
  buildExerciseVideosModule,
  parseExerciseVideosCsv,
  videoObjectKey,
  type VideoCsvRow,
} from '../../scripts/exercise-videos-lib';
import { EXERCISE_VIDEOS, VIDEO_URLS, videoOf } from '../../src/shared/exercise-videos';

const VALID_SHA = 'a'.repeat(64);
const KNOWN = new Set(['ex_press_banca', 'ex_plancha', 'fx_Dumbbell_Bench_Press']);
const HEADER = 'exercise_id,slug,source,source_ref,sha256,duration_s,hold_at_s\n';

function loadCatalogIdsFromSqlite(): Set<string> {
  const sql = readdirSync('migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => readFileSync(`migrations/${f}`, 'utf8'))
    .join('\n');
  const raw = execFileSync('sqlite3', ['-json', ':memory:'], {
    input: `${sql}\nSELECT id FROM exercises;\n`,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
  const rows = JSON.parse(raw) as Array<{ id: string }>;
  return new Set(rows.map((r) => r.id));
}

describe('exercise-videos-lib', () => {
  it('computes content-hashed videoObjectKey', () => {
    expect(videoObjectKey('barbell-bench-press', `abcdef1234567890${'0'.repeat(48)}`)).toBe(
      'barbell-bench-press-abcdef12.mp4',
    );
  });

  it('parses valid rows with optional hold_at_s and custom source', () => {
    const csv =
      HEADER +
      `ex_press_banca,barbell-bench-press,wfv,barbell-bench-press,${VALID_SHA},5.7,\n` +
      `ex_plancha,plank-hold,custom,custom-plank,${'b'.repeat(64)},8,2.5\n` +
      `fx_Dumbbell_Bench_Press,dumbbell-bench-press,wfv,dumbbell-bench-press,${'c'.repeat(64)},7.5,0\n`;

    const rows = parseExerciseVideosCsv(csv, KNOWN);
    expect(rows).toEqual([
      {
        exercise_id: 'ex_press_banca',
        slug: 'barbell-bench-press',
        source: 'wfv',
        source_ref: 'barbell-bench-press',
        sha256: VALID_SHA,
        duration_s: 5.7,
      },
      {
        exercise_id: 'ex_plancha',
        slug: 'plank-hold',
        source: 'custom',
        source_ref: 'custom-plank',
        sha256: 'b'.repeat(64),
        duration_s: 8,
        hold_at_s: 2.5,
      },
      {
        exercise_id: 'fx_Dumbbell_Bench_Press',
        slug: 'dumbbell-bench-press',
        source: 'wfv',
        source_ref: 'dumbbell-bench-press',
        sha256: 'c'.repeat(64),
        duration_s: 7.5,
        hold_at_s: 0,
      },
    ]);
    expect('hold_at_s' in rows[0]).toBe(false);
  });

  it('rejects unknown exercise_id', () => {
    const csv = HEADER + `ex_no_existe,barbell-bench-press,wfv,barbell-bench-press,${VALID_SHA},5,\n`;
    expect(() => parseExerciseVideosCsv(csv, KNOWN)).toThrow(/ex_no_existe/);
  });

  it('rejects invalid slugs (uppercase, underscore, spaces, empty)', () => {
    for (const badSlug of ['Barbell-Press', 'barbell_press', 'barbell press', '']) {
      const csv = HEADER + `ex_press_banca,${badSlug},wfv,ref,${VALID_SHA},5,\n`;
      expect(() => parseExerciseVideosCsv(csv, KNOWN), badSlug).toThrow(/slug/i);
    }
  });

  it('rejects invalid source outside wfv | custom', () => {
    const csv = HEADER + `ex_press_banca,barbell-bench-press,youtube,ref,${VALID_SHA},5,\n`;
    expect(() => parseExerciseVideosCsv(csv, KNOWN)).toThrow(/source/i);
  });

  it('rejects sha256 that is not 64 lowercase hex chars', () => {
    for (const badSha of ['A'.repeat(64), 'a'.repeat(63), 'g'.repeat(64), '']) {
      const csv = HEADER + `ex_press_banca,barbell-bench-press,wfv,ref,${badSha},5,\n`;
      expect(() => parseExerciseVideosCsv(csv, KNOWN), badSha).toThrow(/sha256/i);
    }
  });

  it('rejects duration_s <= 0 or NaN', () => {
    for (const badDur of ['0', '-1.5', 'abc', '']) {
      const csv = HEADER + `ex_press_banca,barbell-bench-press,wfv,ref,${VALID_SHA},${badDur},\n`;
      expect(() => parseExerciseVideosCsv(csv, KNOWN), badDur).toThrow(/duration_s/i);
    }
  });

  it('rejects hold_at_s negative, >= duration_s, or NaN', () => {
    for (const badHold of ['-0.1', '5', '5.1', 'nope']) {
      const csv = HEADER + `ex_press_banca,barbell-bench-press,wfv,ref,${VALID_SHA},5,${badHold}\n`;
      expect(() => parseExerciseVideosCsv(csv, KNOWN), badHold).toThrow(/hold_at_s/i);
    }
  });

  it('rejects duplicate exercise_id', () => {
    const csv =
      HEADER +
      `ex_press_banca,barbell-bench-press,wfv,ref1,${VALID_SHA},5,\n` +
      `ex_press_banca,barbell-bench-press,wfv,ref2,${VALID_SHA},5,\n`;
    expect(() => parseExerciseVideosCsv(csv, KNOWN)).toThrow(/ex_press_banca/);
  });

  it('buildExerciseVideosModule includes hold_at_s only when defined and emits Object.hasOwn in videoOf', () => {
    const rows: VideoCsvRow[] = [
      {
        exercise_id: 'ex_z',
        slug: 'z-move',
        source: 'wfv',
        source_ref: 'z-move',
        sha256: VALID_SHA,
        duration_s: 6,
      },
      {
        exercise_id: 'ex_a',
        slug: 'a-hold',
        source: 'custom',
        source_ref: 'a-hold',
        sha256: 'b'.repeat(64),
        duration_s: 8,
        hold_at_s: 3.2,
      },
    ];
    const code = buildExerciseVideosModule(rows);
    expect(code).toContain('Object.hasOwn(EXERCISE_VIDEOS, id)');
    expect(code.indexOf("'ex_a'")).toBeLessThan(code.indexOf("'ex_z'"));
    expect(code).toMatch(/'ex_a': \{[^}]*hold_at_s: 3\.2[^}]*\}/);
    expect(code).toMatch(/'ex_z': \{[^}]*\}/);
    expect(code).not.toMatch(/'ex_z': \{[^}]*hold_at_s/);
  });
});

describe('generated src/shared/exercise-videos.ts manifest', () => {
  it('contains 107 exercises and 99 unique video URLs', () => {
    expect(Object.keys(EXERCISE_VIDEOS)).toHaveLength(107);
    expect(VIDEO_URLS.size).toBe(99);

    expect(videoOf('fx_Seated_Dumbbell_Press')?.url).toBe(videoOf('fx_Dumbbell_Shoulder_Press')?.url);
    expect(videoOf('ex_pullover')?.url).toBe(videoOf('fx_Straight-Arm_Pulldown')?.url);
    expect(videoOf('ex_pajaros')?.url).toBe(videoOf('fx_Reverse_Flyes')?.url);
    expect(videoOf('ex_peso_muerto_rumano')?.url).toBe(videoOf('fx_Stiff-Legged_Barbell_Deadlift')?.url);
    expect(videoOf('fx_Barbell_Shoulder_Press')?.url).toBe(videoOf('ex_press_militar')?.url);
    expect(videoOf('ex_crunch')?.source).toBe('custom');
    expect(videoOf('ex_bird_dog')?.source).toBe('custom');
    expect(videoOf('ex_plancha_lateral')?.hold_at_s).toBe(1);
  });

  it('formats every url as /ex-video/<slug>-<8hex>.mp4', () => {
    for (const [id, entry] of Object.entries(EXERCISE_VIDEOS)) {
      expect(entry.url, id).toMatch(/^\/ex-video\/[a-z0-9-]+-[a-f0-9]{8}\.mp4$/);
      expect(entry.duration_s, id).toBeGreaterThan(0);
    }
  });

  it('maps only exercise_ids that exist in SQLite migrations catalog', () => {
    const catalogIds = loadCatalogIdsFromSqlite();
    const missing = Object.keys(EXERCISE_VIDEOS).filter((id) => !catalogIds.has(id));
    expect(missing).toEqual([]);
  });

  it('looks up known and unknown exercise ids safely via videoOf', () => {
    expect(videoOf('ex_press_banca')?.url).toMatch(/^\/ex-video\/barbell-bench-press-[a-f0-9]{8}\.mp4$/);
    expect(videoOf('ex_no_existe')).toBeUndefined();
    expect(videoOf('constructor')).toBeUndefined();
  });
});
