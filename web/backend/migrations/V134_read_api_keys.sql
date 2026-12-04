-- =============================================================================
-- Migración V134: Llaves de API de Solo Lectura (crm.read_api_keys + logs)
-- =============================================================================
-- Permite generar API Keys dedicadas (formato ro_<prefix>_<secret>) con
-- scopes de solo lectura sobre leads, exportación Excel e historial de cambios
-- de estado, independientes de las llaves de ingesta (crm.api_clients).
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS crm.read_api_keys (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre                  TEXT NOT NULL,
    descripcion             TEXT,
    api_key_prefix          TEXT NOT NULL,
    api_key_hash            TEXT NOT NULL,
    scopes                  TEXT[] NOT NULL DEFAULT ARRAY['leads:read', 'leads:export', 'leads:history'],
    rate_limit_per_minute   INTEGER NOT NULL DEFAULT 60,
    ip_whitelist            TEXT[],
    activo                  BOOLEAN NOT NULL DEFAULT TRUE,
    expires_at              TIMESTAMPTZ,
    revoked_at              TIMESTAMPTZ,
    last_used_at            TIMESTAMPTZ,
    request_count           BIGINT NOT NULL DEFAULT 0,
    created_by              UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_read_api_keys_prefix
    ON crm.read_api_keys (api_key_prefix);

CREATE TABLE IF NOT EXISTS crm.read_api_key_logs (
    id              BIGSERIAL PRIMARY KEY,
    key_id          UUID REFERENCES crm.read_api_keys(id) ON DELETE CASCADE,
    api_key_prefix  TEXT,
    ip              TEXT,
    method          TEXT NOT NULL DEFAULT 'GET',
    path            TEXT NOT NULL,
    query_params    JSONB,
    status_code     INTEGER NOT NULL,
    error_msg       TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_read_api_key_logs_key
    ON crm.read_api_key_logs (key_id, created_at DESC);

COMMIT;
