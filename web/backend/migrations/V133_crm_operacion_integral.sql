-- =============================================================================
-- Migración V133: Operación Integral CRM (Fases 1, 2 y 3)
-- =============================================================================
-- Reglas críticas:
--   1. NO modifica, renombra ni elimina registros existentes de crm.estados_lead
--      (preserva 100% de los 11 estados actuales en Producción).
--   2. Todas las tablas y columnas nuevas son aditivas e idempotentes.
--   3. Incluye trigger append-only (inmutable) sobre historiales de auditoría.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Subestados de Lead (sin alterar crm.estados_lead existentes)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm.lead_subestados (
    id          SERIAL PRIMARY KEY,
    estado_id   INTEGER NOT NULL REFERENCES crm.estados_lead(id) ON DELETE CASCADE,
    nombre      TEXT NOT NULL,
    orden       INTEGER NOT NULL DEFAULT 0,
    es_sistema  BOOLEAN NOT NULL DEFAULT FALSE,
    activo      BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (estado_id, nombre)
);

CREATE INDEX IF NOT EXISTS idx_lead_subestados_estado
    ON crm.lead_subestados (estado_id, orden, id)
    WHERE activo = TRUE;

ALTER TABLE crm.leads
    ADD COLUMN IF NOT EXISTS subestado_id INTEGER REFERENCES crm.lead_subestados(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_leads_subestado
    ON crm.leads (subestado_id)
    WHERE subestado_id IS NOT NULL;

-- Seed inicial de subestados sobre los estados existentes en PROD (sin tocar crm.estados_lead)
DO $$
DECLARE
    v_est_id INTEGER;
BEGIN
    SELECT id INTO v_est_id FROM crm.estados_lead WHERE LOWER(TRIM(nombre)) IN ('no contesta', 'no contactable') AND activo = TRUE ORDER BY id LIMIT 1;
    IF v_est_id IS NOT NULL THEN
        INSERT INTO crm.lead_subestados (estado_id, nombre, orden, es_sistema) VALUES
            (v_est_id, 'No contesta 1er intento', 1, TRUE),
            (v_est_id, 'Buzón / Apagado', 2, TRUE),
            (v_est_id, 'Reprogramar contacto', 3, TRUE)
        ON CONFLICT (estado_id, nombre) DO NOTHING;
    END IF;

    SELECT id INTO v_est_id FROM crm.estados_lead WHERE LOWER(TRIM(nombre)) = 'contactado' AND activo = TRUE ORDER BY id LIMIT 1;
    IF v_est_id IS NOT NULL THEN
        INSERT INTO crm.lead_subestados (estado_id, nombre, orden, es_sistema) VALUES
            (v_est_id, 'En calificación', 1, TRUE),
            (v_est_id, 'Calificado', 2, TRUE),
            (v_est_id, 'Pendiente de información', 3, TRUE)
        ON CONFLICT (estado_id, nombre) DO NOTHING;
    END IF;

    SELECT id INTO v_est_id FROM crm.estados_lead WHERE LOWER(TRIM(nombre)) IN ('cita', 'cita agendada') AND activo = TRUE ORDER BY id LIMIT 1;
    IF v_est_id IS NOT NULL THEN
        INSERT INTO crm.lead_subestados (estado_id, nombre, orden, es_sistema) VALUES
            (v_est_id, 'Cita Oficina', 1, TRUE),
            (v_est_id, 'Cita Meet / Virtual', 2, TRUE),
            (v_est_id, 'Cita Domiciliaria', 3, TRUE),
            (v_est_id, 'Reprogramada', 4, TRUE)
        ON CONFLICT (estado_id, nombre) DO NOTHING;
    END IF;

    SELECT id INTO v_est_id FROM crm.estados_lead WHERE LOWER(TRIM(nombre)) IN ('no interesado', 'desistio', 'perdido') AND activo = TRUE ORDER BY id LIMIT 1;
    IF v_est_id IS NOT NULL THEN
        INSERT INTO crm.lead_subestados (estado_id, nombre, orden, es_sistema) VALUES
            (v_est_id, 'Descalificado por presupuesto', 1, TRUE),
            (v_est_id, 'Compró en otro proyecto', 2, TRUE),
            (v_est_id, 'Fuera de zona / cobertura', 3, TRUE)
        ON CONFLICT (estado_id, nombre) DO NOTHING;
    END IF;

    SELECT id INTO v_est_id FROM crm.estados_lead WHERE LOWER(TRIM(nombre)) IN ('separación', 'separacion') AND activo = TRUE ORDER BY id LIMIT 1;
    IF v_est_id IS NOT NULL THEN
        INSERT INTO crm.lead_subestados (estado_id, nombre, orden, es_sistema) VALUES
            (v_est_id, 'Separación vigente', 1, TRUE),
            (v_est_id, 'Documentación incompleta', 2, TRUE),
            (v_est_id, 'Próxima a vencer / Prórroga', 3, TRUE)
        ON CONFLICT (estado_id, nombre) DO NOTHING;
    END IF;

    SELECT id INTO v_est_id FROM crm.estados_lead WHERE LOWER(TRIM(nombre)) IN ('venta concretada', 'venta') AND activo = TRUE ORDER BY id LIMIT 1;
    IF v_est_id IS NOT NULL THEN
        INSERT INTO crm.lead_subestados (estado_id, nombre, orden, es_sistema) VALUES
            (v_est_id, 'Expediente en Legal', 1, TRUE),
            (v_est_id, 'Contrato emitido', 2, TRUE),
            (v_est_id, 'Venta cerrada completa', 3, TRUE)
        ON CONFLICT (estado_id, nombre) DO NOTHING;
    END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Glosario de Fuentes y Alias Anti-duplicados
-- ---------------------------------------------------------------------------
ALTER TABLE crm.fuentes ADD COLUMN IF NOT EXISTS es_glosario_aprobado BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE crm.fuentes ADD COLUMN IF NOT EXISTS categoria TEXT NOT NULL DEFAULT 'externa';
ALTER TABLE crm.fuentes ADD COLUMN IF NOT EXISTS es_red_social BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE crm.fuentes
SET es_red_social = TRUE,
    categoria = 'red_social'
WHERE LOWER(nombre) ~ '(facebook|meta|instagram|tiktok|linkedin|youtube|twitter|whatsapp|wa )';

CREATE TABLE IF NOT EXISTS crm.fuente_aliases (
    id          SERIAL PRIMARY KEY,
    alias       TEXT NOT NULL,
    fuente_id   INTEGER NOT NULL REFERENCES crm.fuentes(id) ON DELETE CASCADE,
    created_by  UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (alias)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_fuente_aliases_lower
    ON crm.fuente_aliases (LOWER(TRIM(alias)));

-- ---------------------------------------------------------------------------
-- 3. SLA Escalonado (Inmediato, 30m, 2h, 24h) + Vencimiento Separaciones (7 días)
-- ---------------------------------------------------------------------------
ALTER TABLE crm.leads ADD COLUMN IF NOT EXISTS sla_inmediato_notificado_at TIMESTAMPTZ;
ALTER TABLE crm.leads ADD COLUMN IF NOT EXISTS sla_30m_notificado_at TIMESTAMPTZ;
ALTER TABLE crm.leads ADD COLUMN IF NOT EXISTS sla_2h_notificado_at TIMESTAMPTZ;

ALTER TABLE crm.separaciones_registros ADD COLUMN IF NOT EXISTS alerta_48h_sent_at TIMESTAMPTZ;
ALTER TABLE crm.separaciones_registros ADD COLUMN IF NOT EXISTS alerta_24h_sent_at TIMESTAMPTZ;
ALTER TABLE crm.separaciones_registros ADD COLUMN IF NOT EXISTS alerta_hoy_sent_at TIMESTAMPTZ;
ALTER TABLE crm.separaciones_registros ADD COLUMN IF NOT EXISTS fecha_vencimiento_ampliada_por UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE crm.separaciones_registros ADD COLUMN IF NOT EXISTS motivo_ampliacion TEXT;

INSERT INTO public.app_settings (key, value)
VALUES (
    'sla_config',
    '{"alerta_inmediata_habilitada": true, "min_30m": 30, "min_2h": 120, "horas_24h": 24, "separacion_vigencia_dias": 7}'::jsonb
)
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. Citas y Control de Movilidad (Formato de Lady)
-- ---------------------------------------------------------------------------
ALTER TABLE crm.contactos ADD COLUMN IF NOT EXISTS modalidad_cita TEXT;

CREATE TABLE IF NOT EXISTS crm.solicitudes_movilidad (
    id                  BIGSERIAL PRIMARY KEY,
    lead_id             INTEGER REFERENCES crm.leads(id) ON DELETE CASCADE,
    contacto_id         INTEGER REFERENCES crm.contactos(id) ON DELETE SET NULL,
    asesor_id           UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    supervisor_id       UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    proyecto            TEXT NOT NULL,
    fecha_visita        TIMESTAMPTZ NOT NULL,
    punto_recojo        TEXT NOT NULL,
    referencia_recojo   TEXT,
    num_acompanantes    INTEGER NOT NULL DEFAULT 0,
    cliente_nombre      TEXT NOT NULL,
    cliente_telefono    TEXT,
    cliente_dni         TEXT,
    requiere_movilidad  BOOLEAN NOT NULL DEFAULT TRUE,
    tipo_unidad         TEXT DEFAULT 'Automovil',
    chofer_asignado     TEXT,
    placa               TEXT,
    estado              TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aprobada', 'en_ruta', 'completada', 'cancelada')),
    observaciones       TEXT,
    aprobado_por        UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_solicitudes_movilidad_fecha
    ON crm.solicitudes_movilidad (fecha_visita DESC, estado);

CREATE INDEX IF NOT EXISTS idx_solicitudes_movilidad_lead
    ON crm.solicitudes_movilidad (lead_id)
    WHERE lead_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 5. Checklist Documental & Revisión Legal (Separación 3 docs / Venta 6 docs)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm.lead_documentos (
    id                  BIGSERIAL PRIMARY KEY,
    lead_id             INTEGER NOT NULL REFERENCES crm.leads(id) ON DELETE CASCADE,
    separacion_id       BIGINT REFERENCES crm.separaciones_registros(id) ON DELETE SET NULL,
    etapa               TEXT NOT NULL CHECK (etapa IN ('separacion', 'venta', 'general')),
    tipo_documento      TEXT NOT NULL,
    nombre_archivo      TEXT NOT NULL,
    content_type        TEXT NOT NULL DEFAULT 'application/pdf',
    tamano_bytes        INTEGER NOT NULL DEFAULT 0,
    contenido           BYTEA NOT NULL,
    firmado_por_cliente BOOLEAN NOT NULL DEFAULT FALSE,
    estado_revision     TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado_revision IN ('pendiente', 'aprobado', 'observado')),
    observacion_legal   TEXT,
    revisado_por        UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    revisado_at         TIMESTAMPTZ,
    subido_por          UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lead_documentos_lead_etapa
    ON crm.lead_documentos (lead_id, etapa, created_at DESC);

ALTER TABLE crm.leads ADD COLUMN IF NOT EXISTS legal_estado TEXT NOT NULL DEFAULT 'sin_enviar';
ALTER TABLE crm.leads ADD COLUMN IF NOT EXISTS legal_observaciones TEXT;
ALTER TABLE crm.leads ADD COLUMN IF NOT EXISTS legal_revisado_por UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE crm.leads ADD COLUMN IF NOT EXISTS legal_revisado_at TIMESTAMPTZ;

-- ---------------------------------------------------------------------------
-- 6. Inventario Maestro de Lotes & Cotizador
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm.lotes_inventario (
    id                  BIGSERIAL PRIMARY KEY,
    proyecto            TEXT NOT NULL,
    manzana             TEXT NOT NULL DEFAULT '',
    lote                TEXT NOT NULL,
    etapa               TEXT,
    area_m2             NUMERIC(10, 2),
    moneda              TEXT NOT NULL DEFAULT 'PEN' CHECK (moneda IN ('PEN', 'USD')),
    precio_lista        NUMERIC(14, 2) NOT NULL DEFAULT 0,
    inicial_minima_pct  NUMERIC(5, 2) NOT NULL DEFAULT 10.00,
    estado              TEXT NOT NULL DEFAULT 'disponible' CHECK (estado IN ('disponible', 'separado', 'vendido', 'bloqueado')),
    lead_id             INTEGER REFERENCES crm.leads(id) ON DELETE SET NULL,
    asesor_id           UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    fecha_separacion    DATE,
    fecha_venta         DATE,
    observaciones       TEXT,
    activo              BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (proyecto, manzana, lote)
);

CREATE INDEX IF NOT EXISTS idx_lotes_inventario_proyecto_estado
    ON crm.lotes_inventario (proyecto, estado)
    WHERE activo = TRUE;

CREATE TABLE IF NOT EXISTS crm.cotizaciones (
    id                  BIGSERIAL PRIMARY KEY,
    codigo              TEXT NOT NULL UNIQUE,
    lead_id             INTEGER REFERENCES crm.leads(id) ON DELETE CASCADE,
    lote_id             BIGINT REFERENCES crm.lotes_inventario(id) ON DELETE SET NULL,
    asesor_id           UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    proyecto            TEXT NOT NULL,
    manzana             TEXT,
    lote                TEXT,
    area_m2             NUMERIC(10, 2),
    moneda              TEXT NOT NULL DEFAULT 'PEN',
    precio_lista        NUMERIC(14, 2) NOT NULL,
    descuento           NUMERIC(14, 2) NOT NULL DEFAULT 0,
    precio_final        NUMERIC(14, 2) NOT NULL,
    cuota_inicial       NUMERIC(14, 2) NOT NULL DEFAULT 0,
    monto_financiar     NUMERIC(14, 2) NOT NULL DEFAULT 0,
    plazo_meses         INTEGER NOT NULL DEFAULT 12,
    tasa_interes_anual  NUMERIC(5, 2) NOT NULL DEFAULT 0,
    cuota_mensual       NUMERIC(14, 2) NOT NULL DEFAULT 0,
    observaciones       TEXT,
    vigencia_hasta      DATE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cotizaciones_lead
    ON crm.cotizaciones (lead_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 7. ROI por Estrategia Comercial & Recursos Comerciales
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm.estrategias_inversion (
    id                  BIGSERIAL PRIMARY KEY,
    anio                INTEGER NOT NULL,
    mes                 INTEGER NOT NULL CHECK (mes BETWEEN 1 AND 12),
    estrategia          TEXT NOT NULL,
    fuente_id           INTEGER REFERENCES crm.fuentes(id) ON DELETE SET NULL,
    campana             TEXT,
    moneda              TEXT NOT NULL DEFAULT 'PEN' CHECK (moneda IN ('PEN', 'USD')),
    monto_invertido     NUMERIC(14, 2) NOT NULL DEFAULT 0,
    notas               TEXT,
    created_by          UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (anio, mes, estrategia)
);

CREATE TABLE IF NOT EXISTS crm.recursos_comerciales (
    id                  BIGSERIAL PRIMARY KEY,
    titulo              TEXT NOT NULL,
    categoria           TEXT NOT NULL CHECK (categoria IN ('brochure', 'plano', 'landing', 'video', 'tarifario', 'otro')),
    proyecto            TEXT,
    descripcion         TEXT,
    url                 TEXT,
    archivo_nombre      TEXT,
    archivo_mime        TEXT,
    archivo_bytes       INTEGER,
    archivo_contenido   BYTEA,
    orden               INTEGER NOT NULL DEFAULT 0,
    activo              BOOLEAN NOT NULL DEFAULT TRUE,
    created_by          UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- 8. Innosoft ERP Sync & Libro de Reclamaciones INDECOPI
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm.innosoft_sync_log (
    id                  BIGSERIAL PRIMARY KEY,
    entidad             TEXT NOT NULL CHECK (entidad IN ('separacion', 'venta', 'lote', 'cliente')),
    referencia_id       BIGINT NOT NULL,
    lead_id             INTEGER REFERENCES crm.leads(id) ON DELETE SET NULL,
    estado              TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'enviado', 'confirmado', 'error')),
    payload             JSONB NOT NULL,
    response_code       INTEGER,
    response_body       TEXT,
    external_id         TEXT,
    intentos            INTEGER NOT NULL DEFAULT 0,
    created_by          UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.app_settings (key, value)
VALUES (
    'innosoft_config',
    '{"enabled": false, "base_url": "", "company_code": "", "auto_sync_on_legal_approve": false}'::jsonb
)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS crm.libro_reclamaciones (
    id                      BIGSERIAL PRIMARY KEY,
    codigo_reclamo          TEXT NOT NULL UNIQUE,
    tipo                    TEXT NOT NULL CHECK (tipo IN ('reclamo', 'queja')),
    fecha_incidente         DATE NOT NULL DEFAULT CURRENT_DATE,
    sede_proyecto           TEXT,
    consumidor_nombre       TEXT NOT NULL,
    consumidor_tipo_doc     TEXT NOT NULL DEFAULT 'DNI',
    consumidor_num_doc      TEXT NOT NULL,
    consumidor_domicilio    TEXT,
    consumidor_telefono     TEXT NOT NULL,
    consumidor_email        TEXT,
    menor_edad              BOOLEAN NOT NULL DEFAULT FALSE,
    apoderado_nombre        TEXT,
    bien_contratado         TEXT NOT NULL DEFAULT 'inmueble' CHECK (bien_contratado IN ('producto', 'servicio', 'inmueble')),
    monto_reclamado         NUMERIC(14, 2),
    descripcion_bien        TEXT,
    detalle_reclamo         TEXT NOT NULL,
    pedido_consumidor       TEXT NOT NULL,
    estado                  TEXT NOT NULL DEFAULT 'registrado' CHECK (estado IN ('registrado', 'en_revision', 'respondido', 'cerrado')),
    respuesta_empresa       TEXT,
    fecha_limite_respuesta  DATE NOT NULL DEFAULT (CURRENT_DATE + 21),
    respondido_at           TIMESTAMPTZ,
    respondido_por          UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- 9. Triggers Append-Only (Historial de auditoría 100% inalterable)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION crm.fn_block_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Registro inalterable: no se permite modificar ni eliminar historial de auditoría (%).', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'crm' AND table_name = 'lead_historial_cambios') THEN
        DROP TRIGGER IF EXISTS trg_lead_historial_cambios_immutable ON crm.lead_historial_cambios;
        CREATE TRIGGER trg_lead_historial_cambios_immutable
            BEFORE UPDATE OR DELETE ON crm.lead_historial_cambios
            FOR EACH ROW EXECUTE FUNCTION crm.fn_block_audit_mutation();
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'crm' AND table_name = 'audit_lead_access') THEN
        DROP TRIGGER IF EXISTS trg_audit_lead_access_immutable ON crm.audit_lead_access;
        CREATE TRIGGER trg_audit_lead_access_immutable
            BEFORE UPDATE OR DELETE ON crm.audit_lead_access
            FOR EACH ROW EXECUTE FUNCTION crm.fn_block_audit_mutation();
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'crm' AND table_name = 'separaciones_audit_log') THEN
        DROP TRIGGER IF EXISTS trg_separaciones_audit_log_immutable ON crm.separaciones_audit_log;
        CREATE TRIGGER trg_separaciones_audit_log_immutable
            BEFORE UPDATE OR DELETE ON crm.separaciones_audit_log
            FOR EACH ROW EXECUTE FUNCTION crm.fn_block_audit_mutation();
    END IF;
END $$;

COMMIT;
