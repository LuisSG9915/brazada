export type Env = {
  DB: D1Database;
  AI: Ai;
  /** Fotos privadas (comida, capturas del reloj): se sirven solo a su dueño. */
  PHOTOS: R2Bucket;
  AI_MODEL: string;
  AI_GATEWAY_ID: string;
  RESEND_API_KEY: string;
  MAIL_FROM: string;
  DEV_LOG_OTP?: string;
  REVIEWER_EMAILS?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
};

export type AppEnv = { Bindings: Env; Variables: { userId: string } };
