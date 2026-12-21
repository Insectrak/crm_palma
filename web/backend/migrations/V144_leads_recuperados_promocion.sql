-- ============================================================================
-- V144: Regla de graduación de Leads Recuperados -> Cartera Principal (Leads)
-- Cuando un lead asignado desde Bolsa TMK, Históricos o Datos Inactivos
-- logra una cita, seguimiento u oportunidad futura (o estado avanzado),
-- se promueve automáticamente a la pestaña principal de Leads manteniendo
-- su trazabilidad e indicadores en es_recuperado / origen_recuperacion.
-- ============================================================================

ALTER TABLE crm.leads
    ADD COLUMN IF NOT EXISTS promovido_a_cartera BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS fecha_promocion_cartera TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS promovido_por UUID REFERENCES auth.users(id) ON DELETE SET NULL;

COMMENT ON COLUMN crm.leads.promovido_a_cartera IS
    'TRUE cuando un lead recuperado (es_recuperado=TRUE) logró cita, seguimiento u oportunidad futura y pasó a la pestaña Leads.';
COMMENT ON COLUMN crm.leads.fecha_promocion_cartera IS
    'Fecha/hora en que el lead recuperado pasó a la cartera regular de Leads.';
COMMENT ON COLUMN crm.leads.promovido_por IS
    'Usuario que registró la gestión o cambio de estado que promovió el lead a Leads.';

-- Backfill idempotente: leads recuperados que ya están en Cita, Seguimiento,
-- Oportunidad Futura, Visita, Negociación, Calificado, Reserva o Ganado.
UPDATE crm.leads l
SET
    promovido_a_cartera = TRUE,
    fecha_promocion_cartera = COALESCE(l.fecha_promocion_cartera, l.updated_at, NOW())
FROM crm.estados_lead e
WHERE e.id = l.estado_id
  AND COALESCE(l.es_recuperado, FALSE) = TRUE
  AND COALESCE(l.promovido_a_cartera, FALSE) = FALSE
  AND (
      TRANSLATE(LOWER(COALESCE(e.nombre, '')), 'áéíóúüñ', 'aeiouun') ~ '(cita|agendad|seguimiento|negociacion|visita|calificado|reserv|separac|matr|ganad|cierr|venta)'
      OR (
          TRANSLATE(LOWER(COALESCE(e.nombre, '')), 'áéíóúüñ', 'aeiouun') LIKE '%oportunidad%'
          OR (
              TRANSLATE(LOWER(COALESCE(e.nombre, '')), 'áéíóúüñ', 'aeiouun') LIKE '%futur%'
              AND TRANSLATE(LOWER(COALESCE(e.nombre, '')), 'áéíóúüñ', 'aeiouun') NOT LIKE '%pasad%'
          )
      )
  );

CREATE INDEX IF NOT EXISTS idx_leads_segmento_cartera_activo
    ON crm.leads (es_recuperado, promovido_a_cartera, created_at DESC)
    WHERE activo = TRUE AND merged_into IS NULL;
