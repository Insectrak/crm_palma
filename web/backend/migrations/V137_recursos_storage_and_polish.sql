-- =============================================================================
-- Migración V137: Recursos en almacenamiento físico hasta 100 MB
--                 y backfill de códigos correlativos en separaciones
-- =============================================================================

BEGIN;

-- 1. Permitir guardar archivos de Recursos Comerciales en disco (/app/uploads_respaldo/Recursos)
ALTER TABLE crm.recursos_comerciales
    ADD COLUMN IF NOT EXISTS storage_path TEXT;

ALTER TABLE crm.recursos_comerciales
    ALTER COLUMN archivo_contenido DROP NOT NULL;

-- 2. Backfill de código correlativo para separaciones/cierres históricos sin código
UPDATE crm.separaciones_registros
SET codigo_correlativo = (CASE WHEN tipo = 'separacion' THEN 'SEP-' ELSE 'CIE-' END)
    || anio::text || '-' || LPAD(id::text, 5, '0')
WHERE codigo_correlativo IS NULL;

COMMIT;
