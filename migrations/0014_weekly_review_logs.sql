-- Un aviso de revisión dominical por usuario y semana (week_end = domingo local).
CREATE TABLE weekly_review_logs (
  user_id TEXT NOT NULL REFERENCES users(id),
  week_end TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (user_id, week_end)
);
