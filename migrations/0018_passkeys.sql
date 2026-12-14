-- Passkeys (WebAuthn): acceso adicional al código por correo.
CREATE TABLE passkeys (
  id TEXT PRIMARY KEY,            -- credential id, base64url
  user_id TEXT NOT NULL REFERENCES users(id),
  public_key TEXT NOT NULL,       -- base64url
  counter INTEGER NOT NULL DEFAULT 0,
  transports TEXT,                -- JSON
  backed_up INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX passkeys_user ON passkeys(user_id);

CREATE TABLE webauthn_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),  -- NULL al iniciar sesión
  kind TEXT NOT NULL CHECK (kind IN ('register','login')),
  challenge TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
