-- ============================================================================
-- V143: Módulo de Leads Recuperados (segmentación de cartera regular vs pools
-- de recuperación: Bolsa TMK, Bolsa de Históricos y Bolsa de Datos Inactivos)
-- ============================================================================

ALTER TABLE crm.leads
    ADD COLUMN IF NOT EXISTS es_recuperado BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS origen_recuperacion TEXT,
    ADD COLUMN IF NOT EXISTS fecha_recuperacion TIMESTAMPTZ;

COMMENT ON COLUMN crm.leads.es_recuperado IS
    'TRUE cuando el lead proviene de Bolsa TMK, Bolsa de Históricos o Bolsa de Datos Inactivos.';
COMMENT ON COLUMN crm.leads.origen_recuperacion IS
    'Pool de recuperación de origen: bolsa_tmk | bolsa_historicos | bolsa_inactivos.';
COMMENT ON COLUMN crm.leads.fecha_recuperacion IS
    'Fecha/hora en que el lead fue asignado o restaurado para recuperación comercial.';

-- Backfill 1: leads provenientes de Bolsa TMK (es_reciclado = TRUE)
UPDATE crm.leads
SET
    es_recuperado = TRUE,
    origen_recuperacion = COALESCE(origen_recuperacion, 'bolsa_tmk'),
    fecha_recuperacion = COALESCE(fecha_recuperacion, fecha_reciclaje, reassigned_at, updated_at, created_at)
WHERE es_reciclado = TRUE
  AND (es_recuperado IS NOT TRUE OR origen_recuperacion IS NULL);

-- Backfill 2: leads provenientes de Bolsa de Históricos
UPDATE crm.leads l
SET
    es_recuperado = TRUE,
    origen_recuperacion = COALESCE(l.origen_recuperacion, 'bolsa_historicos'),
    fecha_recuperacion = COALESCE(l.fecha_recuperacion, l.reassigned_at, l.created_at)
WHERE (
    EXISTS (
        SELECT 1
        FROM crm_legacy.leads_historico lh
        WHERE lh.lead_crm_id = l.id
    )
    OR EXISTS (
        SELECT 1
        FROM crm.fuentes f
        WHERE f.id = l.fuente_id
          AND LOWER(COALESCE(f.nombre, '')) IN ('historico', 'histórico', 'historicos', 'históricos')
    )
)
  AND (l.es_recuperado IS NOT TRUE OR l.origen_recuperacion IS NULL);

-- Índices para segmentación rápida de cartera regular vs Leads Recuperados
CREATE INDEX IF NOT EXISTS idx_leads_es_recuperado_activo
    ON crm.leads (es_recuperado, created_at DESC)
    WHERE activo = TRUE AND merged_into IS NULL;

CREATE INDEX IF NOT EXISTS idx_leads_origen_recuperacion_activo
    ON crm.leads (origen_recuperacion, fecha_recuperacion DESC)
    WHERE activo = TRUE AND es_recuperado = TRUE AND merged_into IS NULL;
