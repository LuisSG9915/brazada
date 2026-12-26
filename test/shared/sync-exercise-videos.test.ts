import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { parseExerciseVideosCsv, type VideoCsvRow } from '../../scripts/exercise-videos-lib';
import {
  R2_BUCKET,
  WFV_REF,
  uniqueUploadTargets,
  verifySha256,
  wfvDownloadUrl,
} from '../../scripts/sync-exercise-videos';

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

describe('sync-exercise-videos', () => {
  it('pins WFV_REF to an immutable commit SHA and targets brazada-videos R2 bucket', () => {
    expect(WFV_REF).toBe('7b91c30325d1bda37258eba8727815705d5c22ef');
    expect(R2_BUCKET).toBe('brazada-videos');
  });

  it('builds the raw GitHub download URL for a workout-free-videos ref and source_ref', () => {
    expect(wfvDownloadUrl('v2.2.0', 'barbell-bench-press')).toBe(
      'https://raw.githubusercontent.com/namnq/workout-free-videos/v2.2.0/media/video/barbell-bench-press.mp4',
    );
    expect(wfvDownloadUrl(WFV_REF, 'push-up')).toBe(
      `https://raw.githubusercontent.com/namnq/workout-free-videos/${WFV_REF}/media/video/push-up.mp4`,
    );
  });

  it('verifies sha256 digests and rejects mismatches (case-insensitive expected hash)', () => {
    const expected = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    expect(verifySha256(Buffer.from('abc'), expected)).toBe(true);
    expect(verifySha256(Buffer.from('abc'), expected.toUpperCase())).toBe(true);
    expect(verifySha256(Buffer.from('abd'), expected)).toBe(false);
    expect(verifySha256(Buffer.from('abc'), '0'.repeat(64))).toBe(false);
  });

  it('deduplicates the 4 shared pairs in data/exercise-videos.csv (92 rows -> 88 unique targets)', () => {
    const csv = readFileSync('data/exercise-videos.csv', 'utf8');
    const rows = parseExerciseVideosCsv(csv, loadCatalogIdsFromSqlite());
    expect(rows).toHaveLength(92);

    const targets = uniqueUploadTargets(rows);
    expect(targets).toHaveLength(88);

    const keys = targets.map((t) => t.key);
    expect(new Set(keys).size).toBe(88);
    expect(targets[0]).toMatchObject({
      key: expect.stringMatching(/^[a-z0-9-]+-[a-f0-9]{8}\.mp4$/),
      source: expect.stringMatching(/^(wfv|custom)$/),
      source_ref: expect.any(String),
      sha256: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
  });

  it('throws if two rows map to the same object key with conflicting sha256', () => {
    const shaA = 'a'.repeat(64);
    const shaB = `aaaaaaaa${'b'.repeat(56)}`;
    const rows: VideoCsvRow[] = [
      {
        exercise_id: 'ex_1',
        slug: 'same-clip',
        source: 'wfv',
        source_ref: 'same-clip',
        sha256: shaA,
        duration_s: 5,
      },
      {
        exercise_id: 'ex_2',
        slug: 'same-clip',
        source: 'wfv',
        source_ref: 'same-clip',
        sha256: shaB,
        duration_s: 5,
      },
    ];
    expect(() => uniqueUploadTargets(rows)).toThrow(/conflicto/i);
  });
});
