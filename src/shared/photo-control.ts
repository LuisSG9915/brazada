/**
 * Órdenes para las fotos: objetos vacíos en R2, no en D1, porque se usan justo cuando se va a restaurar la base.
 * Las pone `npm run fotos` (scripts/fotos.ts). Pasos en docs/respaldos.md.
 */
export const PHOTO_CONTROL_PREFIX = 'control/';
export const PHOTO_CONTROL = {
  /** En `brazada-fotos`: la limpieza de huérfanas no borra nada mientras exista. */
  pause: 'control/limpieza-en-pausa',
  /** En `brazada-fotos`: la próxima limpieza no aplica el freno. Se usa una vez. */
  force: 'control/limpieza-aceptada',
  /** En `brazada-fotos-copia`: devolver las fotos que la base usa y faltan. Se borra al terminar. */
  restore: 'control/recuperar',
} as const;

/** En `brazada-fotos-copia`: resultado de la última copia (`PhotoCopyState`). */
export const PHOTO_COPY_STATE_KEY = 'estado.json';
