-- =============================================================================
-- Migración V136: Inalterabilidad ampliada, Gestor de Carpetas, Evaluación 5%
--                 y Vínculo Separaciones <-> Stock Inventario
-- =============================================================================
-- Nota: No siembra roles ni altera auth.roles ni endpoints de Libro SMTP.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Bitácora inalterable de citas, contactos y llamadas (INSERT/UPDATE/DELETE)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm.interacciones_audit_log (
    id              BIGSERIAL PRIMARY KEY,
    tabla           TEXT NOT NULL,
    registro_id     BIGINT NOT NULL,
    lead_id         INTEGER,
    asesor_id       UUID,
    accion          TEXT NOT NULL,
    snapshot_before JSONB,
    snapshot_after  JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_interacciones_audit_lead
    ON crm.interacciones_audit_log (lead_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_interacciones_audit_log_immutable ON crm.interacciones_audit_log;
CREATE TRIGGER trg_interacciones_audit_log_immutable
    BEFORE UPDATE OR DELETE ON crm.interacciones_audit_log
    FOR EACH ROW EXECUTE FUNCTION crm.fn_block_audit_mutation();

CREATE OR REPLACE FUNCTION crm.fn_log_interaccion_audit()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        INSERT INTO crm.interacciones_audit_log (
            tabla, registro_id, lead_id, asesor_id, accion, snapshot_before, snapshot_after
        )
        VALUES (
            TG_TABLE_NAME, OLD.id, OLD.lead_id, OLD.asesor_id, 'DELETE', to_jsonb(OLD), NULL
        );
        RETURN OLD;
    END IF;

    INSERT INTO crm.interacciones_audit_log (
        tabla, registro_id, lead_id, asesor_id, accion, snapshot_before, snapshot_after
    )
    VALUES (
        TG_TABLE_NAME,
        NEW.id,
        NEW.lead_id,
        NEW.asesor_id,
        TG_OP,
        CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE NULL END,
        to_jsonb(NEW)
    );
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'crm' AND table_name = 'contactos') THEN
        DROP TRIGGER IF EXISTS trg_contactos_no_delete ON crm.contactos;
        DROP TRIGGER IF EXISTS trg_contactos_audit ON crm.contactos;
        CREATE TRIGGER trg_contactos_audit
            AFTER INSERT OR UPDATE OR DELETE ON crm.contactos
            FOR EACH ROW EXECUTE FUNCTION crm.fn_log_interaccion_audit();
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'crm' AND table_name = 'llamadas') THEN
        DROP TRIGGER IF EXISTS trg_llamadas_no_delete ON crm.llamadas;
        DROP TRIGGER IF EXISTS trg_llamadas_audit ON crm.llamadas;
        CREATE TRIGGER trg_llamadas_audit
            AFTER INSERT OR UPDATE OR DELETE ON crm.llamadas
            FOR EACH ROW EXECUTE FUNCTION crm.fn_log_interaccion_audit();
    END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Gestor de Carpetas y Correlativos en crm.lead_documentos
-- ---------------------------------------------------------------------------
ALTER TABLE crm.lead_documentos ADD COLUMN IF NOT EXISTS storage_path TEXT;
ALTER TABLE crm.lead_documentos ADD COLUMN IF NOT EXISTS codigo_correlativo TEXT;
ALTER TABLE crm.lead_documentos ADD COLUMN IF NOT EXISTS carpeta_modulo TEXT;
ALTER TABLE crm.lead_documentos ALTER COLUMN contenido DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_lead_documentos_correlativo
    ON crm.lead_documentos (codigo_correlativo)
    WHERE codigo_correlativo IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. Separaciones: Correlativo, Distrito Cliente y Vínculo con Inventario
-- ---------------------------------------------------------------------------
ALTER TABLE crm.separaciones_registros ADD COLUMN IF NOT EXISTS codigo_correlativo TEXT;
ALTER TABLE crm.separaciones_registros ADD COLUMN IF NOT EXISTS distrito_cliente TEXT;
ALTER TABLE crm.separaciones_registros ADD COLUMN IF NOT EXISTS lote_id BIGINT REFERENCES crm.lotes_inventario(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_separaciones_lote_id
    ON crm.separaciones_registros (lote_id)
    WHERE lote_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. Evaluación mensual completa (95% CRM + 5% Supervisor)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm.evaluaciones_asesores (
    id                  BIGSERIAL PRIMARY KEY,
    anio                INTEGER NOT NULL,
    mes                 INTEGER NOT NULL CHECK (mes BETWEEN 1 AND 12),
    asesor_id           UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    nota_crm_95         NUMERIC(5, 2) NOT NULL DEFAULT 0,
    nota_supervisor_5   NUMERIC(4, 2) NOT NULL DEFAULT 5.00 CHECK (nota_supervisor_5 BETWEEN 0 AND 5),
    total_100           NUMERIC(5, 2) NOT NULL DEFAULT 0,
    comentarios         TEXT,
    evaluado_por        UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (anio, mes, asesor_id)
);

-- ---------------------------------------------------------------------------
-- 5. Permitir categoría 'speech' en Recursos Comerciales
-- ---------------------------------------------------------------------------
ALTER TABLE crm.recursos_comerciales
    DROP CONSTRAINT IF EXISTS recursos_comerciales_categoria_check;

ALTER TABLE crm.recursos_comerciales
    ADD CONSTRAINT recursos_comerciales_categoria_check
    CHECK (categoria IN ('brochure', 'plano', 'landing', 'video', 'tarifario', 'speech', 'otro'));

COMMIT;
