-- V132 — Ampliación de Ficha Técnica del lead (10 preguntas de perfilamiento inmobiliario)
--
-- Agrega 5 nuevas preguntas a las 5 existentes de V129:
--   6. necesidad_interes:   Necesidad e interés del cliente (motivo de adquisición).
--   7. autonomia_decision:  Autonomía de decisión (Sí / No).
--   8. capacidad_compra:    Capacidad de compra (monto promedio de cuota inicial).
--   9. ocupacion:           Ocupación del prospecto.
--  10. proyecto_interes:    Proyecto de interés de la empresa.

BEGIN;

COMMENT ON COLUMN crm.leads.ficha_tecnica IS
    'Cuestionario de perfilamiento inmobiliario: tipo_lote, uso_lote, ubicacion, otros_proyectos, plazo_compra, necesidad_interes, autonomia_decision, capacidad_compra, ocupacion, proyecto_interes.';

CREATE OR REPLACE FUNCTION crm.fn_check_ficha_tecnica_completada(ft JSONB)
RETURNS BOOLEAN AS $$
BEGIN
    IF ft IS NULL THEN
        RETURN FALSE;
    END IF;
    RETURN (
        COALESCE(TRIM(ft->>'tipo_lote'), '') <> '' AND
        COALESCE(TRIM(ft->>'uso_lote'), '') <> '' AND
        COALESCE(TRIM(ft->>'ubicacion'), '') <> '' AND
        COALESCE(TRIM(ft->>'otros_proyectos'), '') <> '' AND
        COALESCE(TRIM(ft->>'plazo_compra'), '') <> '' AND
        COALESCE(TRIM(ft->>'necesidad_interes'), '') <> '' AND
        COALESCE(TRIM(ft->>'autonomia_decision'), '') <> '' AND
        COALESCE(TRIM(ft->>'capacidad_compra'), '') <> '' AND
        COALESCE(TRIM(ft->>'ocupacion'), '') <> '' AND
        COALESCE(TRIM(ft->>'proyecto_interes'), '') <> ''
    );
END;
$$ LANGUAGE plpgsql IMMUTABLE;

UPDATE crm.leads
SET ficha_tecnica_completada = crm.fn_check_ficha_tecnica_completada(ficha_tecnica)
WHERE ficha_tecnica IS NOT NULL AND ficha_tecnica <> '{}'::jsonb;

COMMIT;
