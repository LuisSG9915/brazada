export const FEEDBACK_KINDS = ['problema', 'duda', 'idea'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
export const FEEDBACK_LABEL: Record<FeedbackKind, string> = {
  problema: 'Algo falla',
  duda: 'Una duda',
  idea: 'Una idea',
};
export const FEEDBACK_MAX = 2000;

/** Un mensaje tal como lo ve quien revisa (`GET /api/feedback`). */
export type FeedbackItem = {
  id: string;
  kind: FeedbackKind;
  message: string;
  route: string | null;
  device: string | null;
  email: string;
  created_at: string;
  resolved_at: string | null;
};
