export type Env = {
  DB: D1Database;
  AI: Ai;
  /** Índice Vectorize opcional para búsqueda semántica de alimentos (@cf/baai/bge-m3). */
  FOODS_INDEX?: VectorizeIndex;
  /** Fotos privadas (comida, capturas del reloj): se sirven solo a su dueño. */
  PHOTOS: R2Bucket;
  /** Copia de seguridad de `PHOTOS`, privada. Sin ella no se copia nada. Ver photo-copy.ts. */
  PHOTOS_COPY?: R2Bucket;
  /** Videos públicos de ejercicios y, en `audio/`, pistas de fondo (R2 `brazada-videos`); nunca se mezclan con `PHOTOS`. */
  EXERCISE_VIDEOS?: R2Bucket;
  AI_MODEL: string;
  AI_GATEWAY_ID: string;
  /** Tope de gasto diario estimado en IA de toda la app, en USD (0 la apaga). Ver ai/budget.ts. */
  AI_DAILY_BUDGET_USD?: string;
  RESEND_API_KEY: string;
  MAIL_FROM: string;
  DEV_LOG_OTP?: string;
  REVIEWER_EMAILS?: string;
  /** Cuenta de prueba para la revisión de AppGallery: correo + código fijo de 6 dígitos (ambos o ninguno). Quitar tras la revisión. Ver auth/otp.ts. */
  STORE_REVIEW_EMAIL?: string;
  STORE_REVIEW_CODE?: string;
  /** Correos que pueden crear cuenta (vacío o ausente: cualquiera). Ver auth/signup.ts. */
  SIGNUP_ALLOWLIST?: string;
  /** Tope de usuarios; con ese número o más no se crean cuentas nuevas. */
  MAX_USERS?: string;
  /** Passkeys: dominio y origen de la app. */
  WEBAUTHN_RP_ID: string;
  WEBAUTHN_ORIGIN: string;
  /** Huellas SHA-256 de firma de la app Android (hex con ':', separadas por comas). Sin ellas no hay passkeys en la app. */
  ANDROID_CERT_SHA256?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
};

export type AppEnv = { Bindings: Env; Variables: { userId: string; sessionId: string } };
