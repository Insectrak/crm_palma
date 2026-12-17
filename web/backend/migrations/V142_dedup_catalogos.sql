-- =============================================================================
-- Migración V142: Deduplicación segura e idempotente de catálogos
--   1. crm.tipos_contacto: desactiva duplicados que solo difieren por mayúsculas
--      (conservando la versión capitalizada canónica).
--   2. crm.fuentes: consolida alias obvios ('fb' -> 'Facebook', 'ig' -> 'Instagram')
--      y duplicados por mayúsculas/minúsculas registrando el alias en
--      crm.fuente_aliases, reasignando referencias activas y desactivando el duplicado.
-- =============================================================================

BEGIN;

-- 1. Deduplicar crm.tipos_contacto por LOWER(TRIM(nombre))
WITH ranked AS (
    SELECT
        id,
        LOWER(TRIM(nombre)) AS norm_key,
        ROW_NUMBER() OVER (
            PARTITION BY LOWER(TRIM(nombre))
            ORDER BY
                CASE WHEN nombre ~ '^[A-ZÁÉÍÓÚÑ]' THEN 0 ELSE 1 END,
                orden ASC,
                id ASC
        ) AS rn
    FROM crm.tipos_contacto
    WHERE activo = TRUE
)
UPDATE crm.tipos_contacto tc
SET activo = FALSE
FROM ranked r
WHERE tc.id = r.id
  AND r.rn > 1;

-- 2. Consolidar abreviaturas y duplicados de crm.fuentes en crm.fuente_aliases
DO $$
DECLARE
    v_pair RECORD;
    v_dup_id INTEGER;
    v_canon_id INTEGER;
    v_dup_nombre TEXT;
BEGIN
    -- Pares explícitos abreviatura -> canónica
    FOR v_pair IN
        SELECT * FROM (VALUES
            ('fb', 'facebook'),
            ('ig', 'instagram')
        ) AS t(dup_norm, canon_norm)
    LOOP
        SELECT id, nombre INTO v_dup_id, v_dup_nombre
        FROM crm.fuentes
        WHERE activo = TRUE AND LOWER(TRIM(nombre)) = v_pair.dup_norm
        ORDER BY id ASC
        LIMIT 1;

        SELECT id INTO v_canon_id
        FROM crm.fuentes
        WHERE activo = TRUE AND LOWER(TRIM(nombre)) = v_pair.canon_norm
        ORDER BY id ASC
        LIMIT 1;

        IF v_dup_id IS NOT NULL AND v_canon_id IS NOT NULL AND v_dup_id <> v_canon_id THEN
            INSERT INTO crm.fuente_aliases (alias, fuente_id)
            VALUES (v_dup_nombre, v_canon_id)
            ON CONFLICT DO NOTHING;

            UPDATE crm.fuente_aliases SET fuente_id = v_canon_id WHERE fuente_id = v_dup_id;
            UPDATE crm.leads SET fuente_id = v_canon_id WHERE fuente_id = v_dup_id;
            IF EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'crm' AND table_name = 'lead_recontactos' AND column_name = 'fuente_id'
            ) THEN
                UPDATE crm.lead_recontactos SET fuente_id = v_canon_id WHERE fuente_id = v_dup_id;
            END IF;
            IF EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'crm' AND table_name = 'estrategias_inversion' AND column_name = 'fuente_id'
            ) THEN
                UPDATE crm.estrategias_inversion SET fuente_id = v_canon_id WHERE fuente_id = v_dup_id;
            END IF;

            UPDATE crm.fuentes SET activo = FALSE WHERE id = v_dup_id;
        END IF;
    END LOOP;

    -- Duplicados exactos por LOWER(TRIM(nombre)) (ej. 'Referido' vs 'REFERIDO')
    FOR v_pair IN
        SELECT
            LOWER(TRIM(nombre)) AS norm_key,
            (ARRAY_AGG(id ORDER BY
                CASE WHEN nombre ~ '^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]' THEN 0 ELSE 1 END,
                orden ASC, id ASC
            ))[1] AS canon_id
        FROM crm.fuentes
        WHERE activo = TRUE
        GROUP BY LOWER(TRIM(nombre))
        HAVING COUNT(*) > 1
    LOOP
        FOR v_dup_id, v_dup_nombre IN
            SELECT id, nombre
            FROM crm.fuentes
            WHERE activo = TRUE
              AND LOWER(TRIM(nombre)) = v_pair.norm_key
              AND id <> v_pair.canon_id
        LOOP
            INSERT INTO crm.fuente_aliases (alias, fuente_id)
            VALUES (v_dup_nombre, v_pair.canon_id)
            ON CONFLICT DO NOTHING;

            UPDATE crm.fuente_aliases SET fuente_id = v_pair.canon_id WHERE fuente_id = v_dup_id;
            UPDATE crm.leads SET fuente_id = v_pair.canon_id WHERE fuente_id = v_dup_id;
            IF EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'crm' AND table_name = 'lead_recontactos' AND column_name = 'fuente_id'
            ) THEN
                UPDATE crm.lead_recontactos SET fuente_id = v_pair.canon_id WHERE fuente_id = v_dup_id;
            END IF;
            IF EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'crm' AND table_name = 'estrategias_inversion' AND column_name = 'fuente_id'
            ) THEN
                UPDATE crm.estrategias_inversion SET fuente_id = v_pair.canon_id WHERE fuente_id = v_dup_id;
            END IF;

            UPDATE crm.fuentes SET activo = FALSE WHERE id = v_dup_id;
        END LOOP;
    END LOOP;
END $$;

COMMIT;
