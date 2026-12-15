-- =============================================================================
-- Migración V141: Backfill idempotente de ventas cerradas (Comisiones / Lead)
--                 hacia crm.cierres_lotes_registros (Gestión de Lotes -> Cierres)
-- =============================================================================

BEGIN;

INSERT INTO crm.cierres_lotes_registros (
    anio, mes, mes_nombre, orden_fila,
    asesor, proyecto, lote, cliente_nombre, distrito,
    fecha_ingreso_inicial, fecha_ingreso_date,
    monto_total, moneda, pct_inicial, pct_inicial_raw,
    estrategia, cantidad_inicial, observaciones,
    origen, lead_id, created_by, updated_by
)
SELECT
    sr.anio,
    sr.mes,
    sr.mes_nombre,
    COALESCE(sr.orden_fila, 1),
    sr.asesor,
    sr.proyecto,
    sr.lote,
    COALESCE(
        NULLIF(TRIM(COALESCE(l.nombres, '') || ' ' || COALESCE(l.apellidos, '')), ''),
        'Cierre ' || COALESCE(sr.lote, '')
    ),
    NULLIF(TRIM(l.ciudad), ''),
    sr.fecha_ingreso,
    sr.fecha_ingreso_date,
    COALESCE(sr.costo_lote, sr.monto_numerico),
    CASE WHEN UPPER(COALESCE(sr.moneda, '')) IN ('USD', 'DOLARES') THEN 'DOLARES' ELSE 'SOLES' END,
    CASE WHEN sr.pct_inicial IS NOT NULL THEN ROUND((sr.pct_inicial / 100.0)::numeric, 4) ELSE NULL END,
    CASE
        WHEN sr.pct_inicial IS NULL THEN NULL
        WHEN sr.pct_inicial >= 100 THEN 'CONTADO'
        ELSE RTRIM(RTRIM(TO_CHAR(sr.pct_inicial, 'FM999990.00'), '0'), '.') || '%'
    END,
    COALESCE(NULLIF(TRIM(f.nombre), ''), NULLIF(TRIM(l.estrategia), ''), NULLIF(TRIM(sr.estrategia), ''), 'Carga Comisiones'),
    sr.monto_inicial,
    'Sincronizado automáticamente (' || COALESCE(sr.codigo_correlativo, 'CIE-' || sr.id::text) || ')',
    'crm',
    sr.lead_id,
    sr.created_by,
    sr.created_by
FROM crm.separaciones_registros sr
LEFT JOIN crm.leads l ON l.id = sr.lead_id
LEFT JOIN crm.fuentes f ON f.id = l.fuente_id
WHERE sr.activo = TRUE
  AND sr.tipo = 'cierre'
  AND sr.registrado_desde IN ('venta_cerrada_crm', 'carga_comisiones')
  AND NOT EXISTS (
      SELECT 1 FROM crm.cierres_lotes_registros cl
      WHERE cl.activo = TRUE
        AND (
            (sr.lead_id IS NOT NULL AND cl.lead_id = sr.lead_id)
            OR (
                LOWER(TRIM(COALESCE(cl.proyecto, ''))) = LOWER(TRIM(COALESCE(sr.proyecto, '')))
                AND LOWER(TRIM(COALESCE(cl.lote, ''))) = LOWER(TRIM(COALESCE(sr.lote, '')))
            )
        )
  );

COMMIT;
