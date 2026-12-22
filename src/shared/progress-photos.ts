export const POSES = ['frente', 'lado', 'espalda'] as const;
export type Pose = (typeof POSES)[number];
export type ProgressPhoto = { id: string; local_date: string; pose: Pose; ext: 'webp' | 'jpg' | 'png' };
/** Tope por cuenta: tres poses al mes durante más de cinco años. */
export const MAX_PROGRESS_PHOTOS = 200;
/** Caracteres de la imagen en base64 (≈1.8 MB). */
export const PHOTO_MAX_CHARS = 2_500_000;

/** Más antigua y más reciente de una pose, para comparar de entrada. `photos` viene por fecha ascendente. */
export function defaultPair(photos: ProgressPhoto[]): [ProgressPhoto, ProgressPhoto] | null {
  return photos.length > 1 ? [photos[0]!, photos[photos.length - 1]!] : null;
}
