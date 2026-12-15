"""
comisiones_service.py — Cálculo automático de comisiones por proyecto y % inicial,
y sincronización en tiempo real de Venta Cerrada -> Inventario & Cotizador + Comisiones.
"""
from __future__ import annotations

from datetime import date, datetime, timezone, timedelta
from typing import Optional

LIMA_TZ = timezone(timedelta(hours=-5))

MONTH_NAMES_ES = {
    1: "ENERO", 2: "FEBRERO", 3: "MARZO", 4: "ABRIL",
    5: "MAYO", 6: "JUNIO", 7: "JULIO", 8: "AGOSTO",
    9: "SETIEMBRE", 10: "OCTUBRE", 11: "NOVIEMBRE", 12: "DICIEMBRE",
}


def _canonical_proyecto_grupo(proyecto: str) -> Optional[str]:
    """Agrupa variantes de nombre de proyecto al cuadro oficial si no hay regla exacta."""
    p = (proyecto or "").strip().lower()
    if not p:
        return None
    if "illary" in p:
        return "Illary"
    if "sierra" in p and "dorad" in p:
        return "Sierra Dorada"
    if any(k in p for k in ("madero", "puerto", "palmeras", "vallarta")):
        return "Puerto Madero"
    return None


def calcular_comision_por_regla(
    cur,
    *,
    proyecto: str,
    costo_lote: float,
    pct_inicial: float,
    tipo_cierre: str = "Cierre autónomo",
    fallback_pct_asesor: float = 2.0,
    fallback_pct_segunda_voz: float = 1.0,
    fallback_pct_supervisor: float = 0.5,
) -> dict:
    """Busca la regla comisional aplicable por proyecto y rango de % inicial."""
    proy_clean = (proyecto or "").strip()
    proy_grupo = _canonical_proyecto_grupo(proy_clean)
    pct_ini = min(100.0, max(0.0, round(float(pct_inicial or 0.0), 2)))
    costo = max(0.0, float(costo_lote or 0.0))

    cur.execute(
        """
        SELECT id, proyecto,
               inicial_desde_pct::float AS inicial_desde_pct,
               inicial_hasta_pct::float AS inicial_hasta_pct,
               pct_comision_asesor::float AS pct_comision_asesor,
               pct_comision_segunda_voz::float AS pct_comision_segunda_voz,
               pct_comision_supervisor::float AS pct_comision_supervisor,
               notas
        FROM crm.comisiones_reglas
        WHERE activo = TRUE
          AND (
              LOWER(TRIM(proyecto)) = LOWER(TRIM(%s))
              OR (%s IS NOT NULL AND LOWER(TRIM(proyecto)) = LOWER(TRIM(%s)))
              OR TRIM(proyecto) = '*'
          )
          AND %s >= inicial_desde_pct
          AND %s <= inicial_hasta_pct
        ORDER BY CASE
                   WHEN LOWER(TRIM(proyecto)) = LOWER(TRIM(%s)) THEN 0
                   WHEN %s IS NOT NULL AND LOWER(TRIM(proyecto)) = LOWER(TRIM(%s)) THEN 1
                   ELSE 2
                 END ASC,
                 inicial_desde_pct DESC,
                 id DESC
        LIMIT 1
        """,
        (proy_clean, proy_grupo, proy_grupo, pct_ini, pct_ini, proy_clean, proy_grupo, proy_grupo),
    )
    rule = cur.fetchone()
    if rule:
        pct_aut = float(rule["pct_comision_asesor"])
        pct_sv = float(rule["pct_comision_segunda_voz"])
        pct_sup = float(rule["pct_comision_supervisor"])
        regla_label = f"{rule['proyecto']} ({rule['inicial_desde_pct']:g}% - {rule['inicial_hasta_pct']:g}%)"
        regla_nota = rule.get("notas") or ""
        regla_id = rule["id"]
    else:
        pct_aut = float(fallback_pct_asesor)
        pct_sv = float(fallback_pct_segunda_voz)
        pct_sup = float(fallback_pct_supervisor)
        regla_label = "Regla general por defecto"
        regla_nota = ""
        regla_id = None

    is_sv = (tipo_cierre or "").strip().lower() == "con segunda voz"
    pct_aplicado = pct_sv if is_sv else pct_aut
    com_asesor = round(costo * (pct_aplicado / 100.0), 2)
    com_sup = round(costo * (pct_sup / 100.0), 2)

    return {
        "regla_id": regla_id,
        "regla_label": regla_label,
        "regla_nota": regla_nota,
        "no_aplica": pct_aplicado <= 0.0,
        "pct_comision_aplicado": round(pct_aplicado, 3),
        "pct_comision_supervisor": round(pct_sup, 3),
        "comision_asesor": com_asesor,
        "comision_supervisor": com_sup,
    }


def registrar_venta_cerrada_en_inventario_y_comisiones(
    cur,
    *,
    lead_id: Optional[int],
    asesor_id: Optional[str],
    asesor_nombre: str,
    proyecto: str,
    manzana: str = "",
    lote: str,
    costo_lote: float,
    monto_inicial: Optional[float] = None,
    pct_inicial: Optional[float] = None,
    moneda: str = "PEN",
    tipo_cierre: str = "Cierre autónomo",
    fecha_venta: Optional[date] = None,
    registrado_desde: str = "venta_cerrada_crm",
    created_by: Optional[str] = None,
    cliente_nombre: Optional[str] = None,
    distrito: Optional[str] = None,
    estrategia: Optional[str] = None,
) -> dict:
    """Actualiza/crea el lote en Inventario como vendido, calcula comisión y sincroniza Cierres."""
    proy = (proyecto or "").strip()
    mz = (manzana or "").strip()
    lt = (lote or "").strip()
    costo = round(float(costo_lote or 0.0), 2)
    mon = (moneda or "PEN").strip().upper()
    if mon not in ("PEN", "USD"):
        mon = "PEN"

    cli_nom = (cliente_nombre or "").strip() or None
    dist_val = (distrito or "").strip() or None
    est_val = (estrategia or "").strip() or None
    if lead_id:
        cur.execute(
            """
            SELECT TRIM(COALESCE(l.nombres, '') || ' ' || COALESCE(l.apellidos, '')) AS cliente,
                   l.ciudad,
                   COALESCE(NULLIF(TRIM(f.nombre), ''), NULLIF(TRIM(l.estrategia), '')) AS est
            FROM crm.leads l
            LEFT JOIN crm.fuentes f ON f.id = l.fuente_id
            WHERE l.id = %s
            LIMIT 1
            """,
            (lead_id,),
        )
        lrow = cur.fetchone()
        if lrow:
            if not cli_nom and (lrow.get("cliente") or "").strip():
                cli_nom = lrow["cliente"].strip()
            if not dist_val and (lrow.get("ciudad") or "").strip():
                dist_val = lrow["ciudad"].strip()
            if not est_val and (lrow.get("est") or "").strip():
                est_val = lrow["est"].strip()

    if monto_inicial is not None and costo > 0:
        m_ini = round(float(monto_inicial), 2)
        p_ini = round((m_ini / costo) * 100.0, 2) if pct_inicial is None else round(float(pct_inicial), 2)
    elif pct_inicial is not None:
        p_ini = round(float(pct_inicial), 2)
        m_ini = round(costo * (p_ini / 100.0), 2)
    else:
        m_ini = 0.0
        p_ini = 0.0

    f_venta = fecha_venta or datetime.now(LIMA_TZ).date()
    anio = f_venta.year
    mes = f_venta.month
    mes_nombre = MONTH_NAMES_ES.get(mes, "ENERO")
    f_str = f_venta.strftime("%d/%m/%Y")
    sim = "US$" if mon == "USD" else "S/"
    monto_raw = f"{sim} {costo:,.2f}"

    # 1. Buscar lote existente en crm.lotes_inventario o agregarlo si no existe
    if mz:
        cur.execute(
            """
            SELECT id FROM crm.lotes_inventario
            WHERE LOWER(TRIM(proyecto)) = LOWER(TRIM(%s))
              AND LOWER(TRIM(COALESCE(manzana, ''))) = LOWER(TRIM(%s))
              AND LOWER(TRIM(lote)) = LOWER(TRIM(%s))
            LIMIT 1
            """,
            (proy, mz, lt),
        )
    else:
        cur.execute(
            """
            SELECT id FROM crm.lotes_inventario
            WHERE LOWER(TRIM(proyecto)) = LOWER(TRIM(%s))
              AND LOWER(TRIM(lote)) = LOWER(TRIM(%s))
            ORDER BY CASE WHEN COALESCE(TRIM(manzana), '') = '' THEN 0 ELSE 1 END, id ASC
            LIMIT 1
            """,
            (proy, lt),
        )
    existing_lote = cur.fetchone()
    if existing_lote:
        lote_id = existing_lote["id"]
        cur.execute(
            """
            UPDATE crm.lotes_inventario
            SET estado = 'vendido',
                lead_id = COALESCE(%s, lead_id),
                asesor_id = COALESCE(%s::uuid, asesor_id),
                precio_lista = CASE WHEN COALESCE(precio_lista, 0) <= 0 THEN %s ELSE precio_lista END,
                fecha_venta = %s,
                activo = TRUE,
                updated_at = NOW()
            WHERE id = %s
            """,
            (lead_id, asesor_id, costo, f_venta, lote_id),
        )
        lote_accion = "actualizado"
    else:
        cur.execute(
            """
            INSERT INTO crm.lotes_inventario (
                proyecto, manzana, lote, moneda, precio_lista, inicial_minima_pct,
                estado, lead_id, asesor_id, fecha_venta, activo
            )
            VALUES (%s, %s, %s, %s, %s, %s, 'vendido', %s, %s::uuid, %s, TRUE)
            RETURNING id
            """,
            (proy, mz, lt, mon, costo, min(100.0, max(0.0, p_ini)), lead_id, asesor_id, f_venta),
        )
        lote_id = cur.fetchone()["id"]
        lote_accion = "creado"

    # 2. Calcular comisión según tabla de reglas (Proyecto + % inicial)
    calc = calcular_comision_por_regla(
        cur,
        proyecto=proy,
        costo_lote=costo,
        pct_inicial=p_ini,
        tipo_cierre=tipo_cierre,
    )

    lote_display = f"Mz.{mz} Lt.{lt}" if mz else lt

    # 3. Actualizar o insertar cierre en crm.separaciones_registros para Comisiones y ROI
    existing_cierre = None
    if lead_id:
        cur.execute(
            """
            SELECT id, codigo_correlativo FROM crm.separaciones_registros
            WHERE lead_id = %s AND tipo = 'cierre' AND activo = TRUE
            ORDER BY id DESC LIMIT 1
            """,
            (lead_id,),
        )
        existing_cierre = cur.fetchone()

    if existing_cierre:
        reg_id = existing_cierre["id"]
        codigo_corr = existing_cierre.get("codigo_correlativo") or f"CIE-{anio}-{reg_id:05d}"
        cur.execute(
            """
            UPDATE crm.separaciones_registros
            SET anio = %s,
                mes = %s,
                mes_nombre = %s,
                asesor = %s,
                proyecto = %s,
                manzana = %s,
                lote = %s,
                lote_id = %s,
                fecha_ingreso = %s,
                fecha_ingreso_date = %s,
                monto_raw = %s,
                monto_numerico = %s,
                costo_lote = %s,
                monto_inicial = %s,
                pct_inicial = %s,
                comision_pct = %s,
                comision_monto = %s,
                comision_supervisor = %s,
                moneda = %s,
                estrategia = COALESCE(%s, estrategia),
                estado = 'VENDIDO',
                registrado_desde = %s,
                codigo_correlativo = %s,
                updated_by = %s::uuid,
                updated_at = NOW()
            WHERE id = %s
            """,
            (
                anio, mes, mes_nombre, asesor_nombre, proy, mz or None, lote_display, lote_id,
                f_str, f_venta, monto_raw, costo, costo, m_ini, p_ini,
                calc["pct_comision_aplicado"], calc["comision_asesor"], calc["comision_supervisor"],
                mon, est_val, registrado_desde, codigo_corr, created_by, reg_id,
            ),
        )
    else:
        cur.execute("SELECT nextval(pg_get_serial_sequence('crm.separaciones_registros', 'id')) AS nid")
        reg_id = int(cur.fetchone()["nid"])
        codigo_corr = f"CIE-{anio}-{reg_id:05d}"
        cur.execute(
            "SELECT COALESCE(MAX(orden_fila), 0) + 1 AS next_orden FROM crm.separaciones_registros WHERE anio = %s AND mes = %s AND activo = TRUE",
            (anio, mes),
        )
        next_orden = int((cur.fetchone() or {}).get("next_orden") or 1)
        cur.execute(
            """
            INSERT INTO crm.separaciones_registros (
                id, tipo, anio, mes, mes_nombre, orden_fila,
                asesor, proyecto, manzana, lote, lote_id, lead_id,
                fecha_ingreso, fecha_ingreso_date,
                monto_raw, monto_numerico, costo_lote, monto_inicial, pct_inicial,
                comision_pct, comision_monto, comision_supervisor,
                moneda, estrategia, estado, origen, registrado_desde, codigo_correlativo, created_by
            )
            VALUES (
                %s, 'cierre', %s, %s, %s, %s,
                %s, %s, %s, %s, %s, %s,
                %s, %s,
                %s, %s, %s, %s, %s,
                %s, %s, %s,
                %s, %s, 'VENDIDO', 'crm', %s, %s, %s::uuid
            )
            """,
            (
                reg_id, anio, mes, mes_nombre, next_orden,
                asesor_nombre, proy, mz or None, lote_display, lote_id, lead_id,
                f_str, f_venta,
                monto_raw, costo, costo, m_ini, p_ini,
                calc["pct_comision_aplicado"], calc["comision_asesor"], calc["comision_supervisor"],
                mon, est_val, registrado_desde, codigo_corr, created_by,
            ),
        )

    # 4. Sincronizar en crm.cierres_lotes_registros para la pestaña Gestión de Lotes -> Cierres
    moneda_cl = "DOLARES" if mon == "USD" else "SOLES"
    pct_ratio = round(min(100.0, max(0.0, p_ini)) / 100.0, 4)
    pct_raw_cl = "CONTADO" if p_ini >= 100.0 else f"{round(p_ini, 2):g}%"
    cli_final = cli_nom or f"Cierre {lote_display}"
    est_final = est_val or ("Carga Comisiones" if registrado_desde == "carga_comisiones" else "CRM Directo")
    obs_cl = f"Sincronizado automáticamente ({codigo_corr} · {tipo_cierre})"

    existing_cl = None
    if lead_id:
        cur.execute(
            """
            SELECT id FROM crm.cierres_lotes_registros
            WHERE activo = TRUE AND lead_id = %s
            ORDER BY id DESC LIMIT 1
            """,
            (lead_id,),
        )
        existing_cl = cur.fetchone()
    if not existing_cl:
        cur.execute(
            """
            SELECT id FROM crm.cierres_lotes_registros
            WHERE activo = TRUE
              AND LOWER(TRIM(COALESCE(proyecto, ''))) = LOWER(TRIM(%s))
              AND LOWER(TRIM(COALESCE(lote, ''))) = LOWER(TRIM(%s))
            ORDER BY id DESC LIMIT 1
            """,
            (proy, lote_display),
        )
        existing_cl = cur.fetchone()

    if existing_cl:
        cierre_lote_id = existing_cl["id"]
        cur.execute(
            """
            UPDATE crm.cierres_lotes_registros
            SET anio = %s,
                mes = %s,
                mes_nombre = %s,
                asesor = %s,
                proyecto = %s,
                lote = %s,
                cliente_nombre = %s,
                distrito = COALESCE(%s, distrito),
                fecha_ingreso_inicial = %s,
                fecha_ingreso_date = %s,
                monto_total = %s,
                moneda = %s,
                pct_inicial = %s,
                pct_inicial_raw = %s,
                estrategia = COALESCE(%s, estrategia),
                cantidad_inicial = %s,
                lead_id = COALESCE(%s, lead_id),
                observaciones = %s,
                updated_by = %s::uuid,
                updated_at = NOW()
            WHERE id = %s
            """,
            (
                anio, mes, mes_nombre, asesor_nombre, proy, lote_display,
                cli_final, dist_val, f_str, f_venta, costo, moneda_cl,
                pct_ratio, pct_raw_cl, est_final, m_ini, lead_id, obs_cl,
                created_by, cierre_lote_id,
            ),
        )
    else:
        cur.execute(
            "SELECT COALESCE(MAX(orden_fila), 0) + 1 AS next_orden FROM crm.cierres_lotes_registros WHERE anio = %s AND mes = %s AND activo = TRUE",
            (anio, mes),
        )
        next_cl_orden = int((cur.fetchone() or {}).get("next_orden") or 1)
        cur.execute(
            """
            INSERT INTO crm.cierres_lotes_registros (
                anio, mes, mes_nombre, orden_fila,
                asesor, proyecto, lote, cliente_nombre, distrito,
                fecha_ingreso_inicial, fecha_ingreso_date,
                monto_total, moneda, pct_inicial, pct_inicial_raw,
                estrategia, cantidad_inicial, observaciones,
                origen, lead_id, created_by, updated_by
            )
            VALUES (
                %s, %s, %s, %s,
                %s, %s, %s, %s, %s,
                %s, %s,
                %s, %s, %s, %s,
                %s, %s, %s,
                'crm', %s, %s::uuid, %s::uuid
            )
            RETURNING id
            """,
            (
                anio, mes, mes_nombre, next_cl_orden,
                asesor_nombre, proy, lote_display, cli_final, dist_val,
                f_str, f_venta,
                costo, moneda_cl, pct_ratio, pct_raw_cl,
                est_final, m_ini, obs_cl,
                lead_id, created_by, created_by,
            ),
        )
        cierre_lote_id = cur.fetchone()["id"]

    return {
        "lote_id": lote_id,
        "lote_accion": lote_accion,
        "cierre_id": reg_id,
        "cierre_lote_id": cierre_lote_id,
        "codigo_correlativo": codigo_corr,
        "costo_lote": costo,
        "monto_inicial": m_ini,
        "pct_inicial": p_ini,
        **calc,
    }
