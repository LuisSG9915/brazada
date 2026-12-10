export type Env = {
  DB: D1Database;
  AI: Ai;
  AI_MODEL: string;
  AI_GATEWAY_ID: string;
  RESEND_API_KEY: string;
  MAIL_FROM: string;
  DEV_LOG_OTP?: string;
};

export type AppEnv = { Bindings: Env; Variables: { userId: string } };
