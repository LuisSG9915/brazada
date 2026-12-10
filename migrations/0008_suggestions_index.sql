CREATE INDEX IF NOT EXISTS sugg_user_date ON suggestions(user_id, for_date, kind, created_at);
