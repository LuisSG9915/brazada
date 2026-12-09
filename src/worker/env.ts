export type Env = {
  DB: D1Database;
  AI: Ai;
  DEEPSEEK_API_KEY: string;
  DEEPSEEK_MODEL: string;
  AI_TEXT_MODEL: string;
  AI_VISION_MODEL: string;
  AI_GATEWAY_ID: string;
  CF_ACCOUNT_ID: string;
  RESEND_API_KEY: string;
  MAIL_FROM: string;
  DEV_LOG_OTP?: string;
};

export type AppEnv = { Bindings: Env; Variables: { userId: string } };
