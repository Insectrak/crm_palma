-- =============================================================================
-- Migración V135: Overrides manuales y origen Ads en ROI por Estrategia
-- =============================================================================

BEGIN;

ALTER TABLE crm.estrategias_inversion
    ADD COLUMN IF NOT EXISTS ingreso_manual NUMERIC(14, 2),
    ADD COLUMN IF NOT EXISTS separaciones_manual INTEGER,
    ADD COLUMN IF NOT EXISTS ventas_manual INTEGER,
    ADD COLUMN IF NOT EXISTS origen_inversion TEXT NOT NULL DEFAULT 'manual';

CREATE UNIQUE INDEX IF NOT EXISTS uq_estrategias_inversion_periodo_lower
    ON crm.estrategias_inversion (anio, mes, LOWER(TRIM(estrategia)));

COMMIT;
