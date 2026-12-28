-- Mensajes de ayuda, reportes e ideas. Llevan cuenta para poder contestar: se borran con ella y a los 180 días.
CREATE TABLE feedback (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('problema', 'duda', 'idea')),
  message TEXT NOT NULL,
  route TEXT,
  device TEXT,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX idx_feedback_user ON feedback(user_id, created_at);
CREATE INDEX idx_feedback_created ON feedback(created_at);
