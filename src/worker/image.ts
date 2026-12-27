export const DATA_URL_IMAGE_RE = /^data:image\/(webp|jpeg|png);base64,([A-Za-z0-9+/=]+)$/;

export function decodeDataUrl(dataUrl: string): {
  bytes: Uint8Array;
  contentType: string;
  ext: 'webp' | 'jpg' | 'png';
} {
  const m = DATA_URL_IMAGE_RE.exec(dataUrl);
  if (!m) throw new Error('imagen_invalida');
  const raw = atob(m[2]);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const sub = m[1] as 'webp' | 'jpeg' | 'png';
  return { bytes, contentType: `image/${sub}`, ext: sub === 'jpeg' ? 'jpg' : sub };
}

/** Comprueba que los bytes iniciales coincidan con el tipo de imagen declarado. */
export function matchesImageBytes(b: Uint8Array, type: string): boolean {
  if (type === 'image/jpeg') return b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (type === 'image/png') return b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  if (type === 'image/webp') {
    if (b.length < 12) return false;
    const txt = (from: number) => String.fromCharCode(...b.slice(from, from + 4));
    return txt(0) === 'RIFF' && txt(8) === 'WEBP';
  }
  return false;
}

export function isValidImageDataUrl(dataUrl: string): boolean {
  try {
    const { bytes, contentType } = decodeDataUrl(dataUrl);
    return matchesImageBytes(bytes, contentType);
  } catch {
    return false;
  }
}
