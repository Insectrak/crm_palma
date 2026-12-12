-- =============================================================================
-- Migración V138: Estandarizar estado de cita 'Atendida' (en lugar de 'Completada')
--                 y tipo de cita 'Visita al proyecto' en catálogo crm.tipos_cita
-- =============================================================================

BEGIN;

-- 1. Renombrar estado de cita 'Completada' -> 'Atendida' manteniendo codigo='completada'
--    para preservar integridad de reportes, filtros y citas históricas.
UPDATE crm.cita_estados
SET nombre = 'Atendida'
WHERE codigo = 'completada'
  AND LOWER(TRIM(nombre)) = 'completada';

-- 2. Asegurar 'Visita al proyecto' disponible en crm.tipos_cita si existe la tabla
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'crm' AND table_name = 'tipos_cita'
    ) THEN
        INSERT INTO crm.tipos_cita (nombre, icono, orden, activo)
        VALUES ('Visita al proyecto', '🏗️', 5, TRUE)
        ON CONFLICT (nombre) DO UPDATE SET activo = TRUE;
    END IF;
END $$;

COMMIT;
