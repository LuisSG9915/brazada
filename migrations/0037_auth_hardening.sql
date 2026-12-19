-- Límite de solicitudes de código por IP (hash, sin guardar la IP) y de retos de login por IP.
CREATE TABLE auth_ip_requests (
  ip_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX auth_ip_requests_idx ON auth_ip_requests (ip_hash, created_at);
ALTER TABLE webauthn_challenges ADD COLUMN ip_hash TEXT;
