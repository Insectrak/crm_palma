-- =============================================================================
-- Migración V139: Flujo de Movilidad en 2 niveles (Supervisora -> Leidy),
--                 campos de Venta Cerrada y Reglas de Comisiones por Proyecto/Inicial
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Movilidad: flujo de aprobación en 2 niveles + quiénes van
-- ---------------------------------------------------------------------------
ALTER TABLE crm.solicitudes_movilidad ADD COLUMN IF NOT EXISTS quienes_van TEXT;
ALTER TABLE crm.solicitudes_movilidad ADD COLUMN IF NOT EXISTS aprobado_supervisor_por UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE crm.solicitudes_movilidad ADD COLUMN IF NOT EXISTS aprobado_supervisor_at TIMESTAMPTZ;
ALTER TABLE crm.solicitudes_movilidad ADD COLUMN IF NOT EXISTS aprobado_movilidad_por UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE crm.solicitudes_movilidad ADD COLUMN IF NOT EXISTS aprobado_movilidad_at TIMESTAMPTZ;
ALTER TABLE crm.solicitudes_movilidad ADD COLUMN IF NOT EXISTS rechazado_por UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE crm.solicitudes_movilidad ADD COLUMN IF NOT EXISTS motivo_rechazo TEXT;

ALTER TABLE crm.solicitudes_movilidad
    DROP CONSTRAINT IF EXISTS solicitudes_movilidad_estado_check;

ALTER TABLE crm.solicitudes_movilidad
    ADD CONSTRAINT solicitudes_movilidad_estado_check
    CHECK (estado = ANY (ARRAY[
        'pendiente'::text,
        'pendiente_supervisor'::text,
        'aprobada_supervisor'::text,
        'aprobada'::text,
        'en_ruta'::text,
        'completada'::text,
        'cancelada'::text,
        'rechazada'::text
    ]));

-- ---------------------------------------------------------------------------
-- 2. Separaciones / Cierres: campos de Venta Cerrada y Comisión calculada
-- ---------------------------------------------------------------------------
ALTER TABLE crm.separaciones_registros ADD COLUMN IF NOT EXISTS manzana TEXT;
ALTER TABLE crm.separaciones_registros ADD COLUMN IF NOT EXISTS costo_lote NUMERIC(14,2);
ALTER TABLE crm.separaciones_registros ADD COLUMN IF NOT EXISTS monto_inicial NUMERIC(14,2);
ALTER TABLE crm.separaciones_registros ADD COLUMN IF NOT EXISTS pct_inicial NUMERIC(6,2);
ALTER TABLE crm.separaciones_registros ADD COLUMN IF NOT EXISTS comision_pct NUMERIC(6,3);
ALTER TABLE crm.separaciones_registros ADD COLUMN IF NOT EXISTS comision_monto NUMERIC(14,2);
ALTER TABLE crm.separaciones_registros ADD COLUMN IF NOT EXISTS comision_segunda_voz NUMERIC(14,2);
ALTER TABLE crm.separaciones_registros ADD COLUMN IF NOT EXISTS comision_supervisor NUMERIC(14,2);
ALTER TABLE crm.separaciones_registros ADD COLUMN IF NOT EXISTS registrado_desde TEXT;

-- ---------------------------------------------------------------------------
-- 3. Tabla de Reglas Comisionales por Proyecto y % de Inicial
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm.comisiones_reglas (
    id                      BIGSERIAL PRIMARY KEY,
    proyecto                TEXT NOT NULL,
    inicial_desde_pct       NUMERIC(6,2) NOT NULL DEFAULT 0,
    inicial_hasta_pct       NUMERIC(6,2) NOT NULL DEFAULT 100,
    pct_comision_asesor     NUMERIC(6,3) NOT NULL DEFAULT 2.000,
    pct_comision_segunda_voz NUMERIC(6,3) NOT NULL DEFAULT 1.000,
    pct_comision_supervisor NUMERIC(6,3) NOT NULL DEFAULT 0.500,
    notas                   TEXT,
    activo                  BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_comisiones_reglas_proyecto
    ON crm.comisiones_reglas (LOWER(proyecto), inicial_desde_pct, inicial_hasta_pct)
    WHERE activo = TRUE;

-- Reglas base iniciales (editables en UI por Gerencia/Admin cuando Judith cargue la tabla oficial)
INSERT INTO crm.comisiones_reglas (
    proyecto, inicial_desde_pct, inicial_hasta_pct,
    pct_comision_asesor, pct_comision_segunda_voz, pct_comision_supervisor, notas
)
SELECT * FROM (VALUES
    ('Illary', 0.00, 19.99, 2.500, 1.250, 0.500, 'Escala base Illary (inicial < 20%)'),
    ('Illary', 20.00, 49.99, 3.000, 1.500, 0.500, 'Escala media Illary (inicial 20% - 49.99%)'),
    ('Illary', 50.00, 100.00, 3.500, 1.750, 0.500, 'Escala alta Illary (inicial >= 50%)'),
    ('Puerto Madero', 0.00, 19.99, 1.800, 0.900, 0.500, 'Escala base Puerto Madero (inicial < 20%)'),
    ('Puerto Madero', 20.00, 49.99, 2.200, 1.100, 0.500, 'Escala media Puerto Madero (inicial 20% - 49.99%)'),
    ('Puerto Madero', 50.00, 100.00, 2.600, 1.300, 0.500, 'Escala alta Puerto Madero (inicial >= 50%)'),
    ('*', 0.00, 19.99, 2.000, 1.000, 0.500, 'Regla general por defecto (< 20% inicial)'),
    ('*', 20.00, 49.99, 2.500, 1.250, 0.500, 'Regla general por defecto (20% - 49.99% inicial)'),
    ('*', 50.00, 100.00, 3.000, 1.500, 0.500, 'Regla general por defecto (>= 50% inicial)')
) AS v(proyecto, inicial_desde_pct, inicial_hasta_pct, pct_comision_asesor, pct_comision_segunda_voz, pct_comision_supervisor, notas)
WHERE NOT EXISTS (SELECT 1 FROM crm.comisiones_reglas LIMIT 1);

COMMIT;
