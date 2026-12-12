-- La ingesta automática autentica por el hash del token: debe ser único y buscable.
CREATE UNIQUE INDEX integrations_ingest_hash ON integrations(ingest_token_hash) WHERE ingest_token_hash IS NOT NULL;
