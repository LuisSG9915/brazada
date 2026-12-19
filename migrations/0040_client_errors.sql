-- Errores técnicos de la app en el dispositivo. Sin cuenta ni identificador: solo qué falló y en qué pantalla.
CREATE TABLE client_errors (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  route TEXT NOT NULL,
  message TEXT NOT NULL,
  stack TEXT,
  app TEXT
);
CREATE INDEX idx_client_errors_at ON client_errors(at);
