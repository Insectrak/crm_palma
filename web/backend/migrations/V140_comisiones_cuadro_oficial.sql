-- =============================================================================
-- Migración V140: Cuadro oficial de comisiones de Asesor Comercial
--   - Proyectos: Puerto Madero (I, II, III / Puerto) y ILLARY / SIERRA DORADA
--   - Regla: Se comisiona a partir de la segunda venta del mes
--   - Escalas por % de inicial (5%, 10%, 20%, 30%, 50%, CONTADO 100%)
-- =============================================================================

BEGIN;

-- Desactivar reglas preliminares anteriores para cargar las escalas oficiales
UPDATE crm.comisiones_reglas
SET activo = FALSE,
    updated_at = NOW()
WHERE activo = TRUE;

INSERT INTO crm.comisiones_reglas (
    proyecto, inicial_desde_pct, inicial_hasta_pct,
    pct_comision_asesor, pct_comision_segunda_voz, pct_comision_supervisor, notas
)
VALUES
    -- Puerto Madero (I, II, III) / Puerto Palmeras / Puerto Vallarta
    ('Puerto Madero', 0.00, 4.99,   0.000, 0.000, 0.500, 'NO APLICA (Inicial menor a 5%)'),
    ('Puerto Madero', 5.00, 9.99,   1.000, 0.500, 0.500, 'Inicial 5% · Puerto Madero (I, II, III / Puerto)'),
    ('Puerto Madero', 10.00, 19.99, 1.400, 0.700, 0.500, 'Inicial 10% · Puerto Madero (I, II, III / Puerto)'),
    ('Puerto Madero', 20.00, 29.99, 1.600, 0.800, 0.500, 'Inicial 20% · Puerto Madero (I, II, III / Puerto)'),
    ('Puerto Madero', 30.00, 49.99, 0.000, 0.000, 0.500, 'NO APLICA (Inicial 30% · Puerto Madero)'),
    ('Puerto Madero', 50.00, 99.99, 1.800, 0.900, 0.500, 'Inicial 50% · Puerto Madero (I, II, III / Puerto)'),
    ('Puerto Madero', 100.00, 100.00, 3.000, 1.500, 0.500, 'CONTADO (100%) · Puerto Madero (I, II, III / Puerto)'),

    -- ILLARY
    ('Illary', 0.00, 4.99,   0.000, 0.000, 0.500, 'NO APLICA (Inicial menor a 5%)'),
    ('Illary', 5.00, 9.99,   0.000, 0.000, 0.500, 'NO APLICA (Inicial 5% · Illary / Sierra Dorada)'),
    ('Illary', 10.00, 19.99, 1.200, 0.600, 0.500, 'Inicial 10% · Illary'),
    ('Illary', 20.00, 29.99, 1.200, 0.600, 0.500, 'Inicial 20% · Illary'),
    ('Illary', 30.00, 49.99, 1.300, 0.650, 0.500, 'Inicial 30% · Illary'),
    ('Illary', 50.00, 99.99, 1.800, 0.900, 0.500, 'Inicial 50% · Illary'),
    ('Illary', 100.00, 100.00, 2.200, 1.100, 0.500, 'CONTADO (100%) · Illary'),

    -- SIERRA DORADA
    ('Sierra Dorada', 0.00, 4.99,   0.000, 0.000, 0.500, 'NO APLICA (Inicial menor a 5%)'),
    ('Sierra Dorada', 5.00, 9.99,   0.000, 0.000, 0.500, 'NO APLICA (Inicial 5% · Illary / Sierra Dorada)'),
    ('Sierra Dorada', 10.00, 19.99, 1.200, 0.600, 0.500, 'Inicial 10% · Sierra Dorada'),
    ('Sierra Dorada', 20.00, 29.99, 1.200, 0.600, 0.500, 'Inicial 20% · Sierra Dorada'),
    ('Sierra Dorada', 30.00, 49.99, 1.300, 0.650, 0.500, 'Inicial 30% · Sierra Dorada'),
    ('Sierra Dorada', 50.00, 99.99, 1.800, 0.900, 0.500, 'Inicial 50% · Sierra Dorada'),
    ('Sierra Dorada', 100.00, 100.00, 2.200, 1.100, 0.500, 'CONTADO (100%) · Sierra Dorada'),

    -- Regla general fallback para otros proyectos
    ('*', 0.00, 4.99,   0.000, 0.000, 0.500, 'Regla general · Inicial < 5%'),
    ('*', 5.00, 19.99,  1.200, 0.600, 0.500, 'Regla general · Inicial 5% - 19.99%'),
    ('*', 20.00, 49.99, 1.500, 0.750, 0.500, 'Regla general · Inicial 20% - 49.99%'),
    ('*', 50.00, 99.99, 1.800, 0.900, 0.500, 'Regla general · Inicial 50% - 99.99%'),
    ('*', 100.00, 100.00, 2.200, 1.100, 0.500, 'Regla general · CONTADO (100%)');

COMMIT;
