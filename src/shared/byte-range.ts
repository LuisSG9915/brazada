export type ByteRange = { start: number; end: number };

const RANGE_RE = /^bytes=(\d*)-(\d*)$/;

/** Parsea un encabezado HTTP `Range` de un solo rango (`bytes=a-b`, `bytes=a-`, `bytes=-n`). */
export function parseByteRange(header: string, size: number): ByteRange | 'invalid' {
  if (!Number.isFinite(size) || size <= 0) return 'invalid';
  const match = RANGE_RE.exec(header.trim());
  if (!match) return 'invalid';
  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return 'invalid';

  if (!startStr) {
    const suffix = Number(endStr);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return 'invalid';
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }

  const start = Number(startStr);
  if (!Number.isSafeInteger(start) || start >= size) return 'invalid';

  if (!endStr) {
    return { start, end: size - 1 };
  }

  const rawEnd = Number(endStr);
  if (!Number.isSafeInteger(rawEnd) || start > rawEnd) return 'invalid';
  return { start, end: Math.min(rawEnd, size - 1) };
}
