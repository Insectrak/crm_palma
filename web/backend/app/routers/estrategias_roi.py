"""
estrategias_roi.py — ROI por Estrategia Comercial, Evaluación Mensual CRM (95%),
Comisiones Gerenciales y Recursos Comerciales.
"""
from __future__ import annotations

import logging
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel, Field

from app.auth.jwt import get_current_user, require_admin
from app.auth.permissions import check_permission, has_permission
from app.auth.schemas import TokenData
from app.database import get_db

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/estrategias-roi", tags=["ROI, Evaluación CRM y Recursos"])

MAX_RESOURCE_BYTES = 15 * 1024 * 1024


class InversionCreateIn(BaseModel):
    anio: int = Field(..., ge=2020, le=2100)
    mes: int = Field(..., ge=1, le=12)
    estrategia: str = Field(..., min_length=1, max_length=150)
    fuente_id: Optional[int] = None
    campana: Optional[str] = None
    moneda: str = "PEN"
    monto_invertido: float = Field(..., ge=0)
    notas: Optional[str] = None


@router.get("")
def get_roi_estrategias(
    anio: Optional[int] = Query(None),
    mes: Optional[int] = Query(None),
    current_user: TokenData = Depends(check_permission("dashboards.view", "supervisor")),
):
    today = date.today()
    y = anio or today.year
    m = mes or today.month
    start_date = f"{y:04d}-{m:02d}-01"

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT i.id, i.anio, i.mes, i.estrategia, i.fuente_id,
                       f.nombre AS fuente_nombre, i.campana, i.moneda,
                       i.monto_invertido::float AS monto_invertido, i.notas
                FROM crm.estrategias_inversion i
                LEFT JOIN crm.fuentes f ON f.id = i.fuente_id
                WHERE i.anio = %s AND i.mes = %s
                ORDER BY i.monto_invertido DESC, i.estrategia
                """,
                (y, m),
            )
            inversiones = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT
                    COALESCE(NULLIF(TRIM(f.nombre), ''), NULLIF(TRIM(l.estrategia), ''), 'Sin fuente') AS estrategia_key,
                    COUNT(DISTINCT l.id)::int AS total_leads,
                    COUNT(DISTINCT l.id) FILTER (
                        WHERE EXISTS (SELECT 1 FROM crm.contactos c WHERE c.lead_id = l.id AND (c.fecha_cita IS NOT NULL OR LOWER(COALESCE(c.resultado,'')) LIKE '%%cita%%'))
                           OR LOWER(COALESCE(e.nombre,'')) LIKE '%%cita%%'
                           OR LOWER(COALESCE(e.nombre,'')) LIKE '%%visita%%'
                    )::int AS leads_con_cita,
                    COUNT(DISTINCT l.id) FILTER (WHERE LOWER(COALESCE(e.nombre,'')) LIKE '%%separac%%')::int AS leads_separacion,
                    COUNT(DISTINCT l.id) FILTER (WHERE LOWER(COALESCE(e.nombre,'')) ~ '(venta concretad|matr|ganad|cierr)')::int AS leads_venta
                FROM crm.leads l
                LEFT JOIN crm.fuentes f ON f.id = l.fuente_id
                LEFT JOIN crm.estados_lead e ON e.id = l.estado_id
                WHERE l.activo = TRUE
                  AND DATE_TRUNC('month', l.created_at AT TIME ZONE 'America/Lima')::date = %s::date
                GROUP BY estrategia_key
                """,
                (start_date,),
            )
            lead_stats = {r["estrategia_key"].lower(): dict(r) for r in cur.fetchall()}

            cur.execute(
                """
                SELECT
                    COALESCE(NULLIF(TRIM(estrategia), ''), 'Sin estrategia') AS est_key,
                    COUNT(*) FILTER (WHERE tipo = 'separacion')::int AS sep_registros,
                    COUNT(*) FILTER (WHERE tipo = 'cierre')::int AS venta_registros,
                    COALESCE(SUM(monto_numerico) FILTER (WHERE tipo = 'separacion'), 0)::float AS monto_separaciones,
                    COALESCE(SUM(monto_numerico) FILTER (WHERE tipo = 'cierre'), 0)::float AS monto_ventas
                FROM crm.separaciones_registros
                WHERE activo = TRUE AND anio = %s AND mes = %s
                GROUP BY est_key
                """,
                (y, m),
            )
            sep_stats = {r["est_key"].lower(): dict(r) for r in cur.fetchall()}

    inv_map = {r["estrategia"].strip().lower(): r for r in inversiones}
    all_keys = sorted(set(inv_map.keys()) | set(lead_stats.keys()) | set(sep_stats.keys()))

    rows = []
    for k in all_keys:
        inv = inv_map.get(k)
        ld = lead_stats.get(k, {})
        sp = sep_stats.get(k, {})

        display_name = (
            (inv or {}).get("estrategia")
            or ld.get("estrategia_key")
            or sp.get("est_key")
            or k.title()
        )
        monto_inv = float((inv or {}).get("monto_invertido") or 0.0)
        leads_cnt = int(ld.get("total_leads") or 0)
        citas_cnt = int(ld.get("leads_con_cita") or 0)
        sep_cnt = max(int(ld.get("leads_separacion") or 0), int(sp.get("sep_registros") or 0))
        ventas_cnt = max(int(ld.get("leads_venta") or 0), int(sp.get("venta_registros") or 0))
        ingreso_ventas = float(sp.get("monto_ventas") or 0.0)
        ingreso_sep = float(sp.get("monto_separaciones") or 0.0)
        ingreso_total = ingreso_ventas if ingreso_ventas > 0 else ingreso_sep

        cpl = round(monto_inv / leads_cnt, 2) if leads_cnt > 0 and monto_inv > 0 else 0.0
        cac = round(monto_inv / ventas_cnt, 2) if ventas_cnt > 0 and monto_inv > 0 else 0.0
        roi_pct = round(((ingreso_total - monto_inv) / monto_inv) * 100.0, 1) if monto_inv > 0 else 0.0

        rows.append({
            "inversion_id": (inv or {}).get("id"),
            "estrategia": display_name,
            "fuente_id": (inv or {}).get("fuente_id"),
            "moneda": (inv or {}).get("moneda") or "PEN",
            "monto_invertido": monto_inv,
            "leads": leads_cnt,
            "citas": citas_cnt,
            "separaciones": sep_cnt,
            "ventas": ventas_cnt,
            "ingreso_ventas": ingreso_ventas,
            "ingreso_separaciones": ingreso_sep,
            "cpl": cpl,
            "cac": cac,
            "roi_pct": roi_pct,
            "notas": (inv or {}).get("notas") or "",
        })

    rows.sort(key=lambda x: (-x["monto_invertido"], -x["ventas"], -x["leads"]))
    total_inv = round(sum(r["monto_invertido"] for r in rows), 2)
    total_ing = round(sum((r["ingreso_ventas"] or r["ingreso_separaciones"]) for r in rows), 2)
    total_leads = sum(r["leads"] for r in rows)
    total_ventas = sum(r["ventas"] for r in rows)

    return {
        "periodo": {"anio": y, "mes": m},
        "totales": {
            "inversion_total": total_inv,
            "ingreso_total": total_ing,
            "leads": total_leads,
            "ventas": total_ventas,
            "cpl_global": round(total_inv / total_leads, 2) if total_leads > 0 and total_inv > 0 else 0.0,
            "roi_global_pct": round(((total_ing - total_inv) / total_inv) * 100.0, 1) if total_inv > 0 else 0.0,
        },
        "items": rows,
    }


@router.post("/inversion", status_code=201)
def upsert_estrategia_inversion(
    data: InversionCreateIn,
    user: TokenData = Depends(check_permission("dashboards.view", "admin")),
):
    mon = data.moneda.strip().upper()
    if mon not in ("PEN", "USD"):
        raise HTTPException(status_code=400, detail="moneda debe ser PEN o USD")
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                INSERT INTO crm.estrategias_inversion (
                    anio, mes, estrategia, fuente_id, campana, moneda, monto_invertido, notas, created_by
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s::uuid)
                ON CONFLICT (anio, mes, estrategia) DO UPDATE SET
                    fuente_id = EXCLUDED.fuente_id,
                    campana = EXCLUDED.campana,
                    moneda = EXCLUDED.moneda,
                    monto_invertido = EXCLUDED.monto_invertido,
                    notas = EXCLUDED.notas,
                    updated_at = NOW()
                RETURNING id, anio, mes, estrategia, moneda, monto_invertido::float AS monto_invertido
                """,
                (
                    data.anio, data.mes, data.estrategia.strip(), data.fuente_id,
                    data.campana, mon, data.monto_invertido, data.notas, user.user_id,
                ),
            )
            row = dict(cur.fetchone())
        conn.commit()
    return row


@router.get("/evaluacion-crm")
def get_evaluacion_mensual_crm(
    anio: Optional[int] = Query(None),
    mes: Optional[int] = Query(None),
    current_user: TokenData = Depends(get_current_user),
):
    """Evaluación mensual por asesor basada al 95% en uso efectivo del CRM."""
    today = date.today()
    y = anio or today.year
    m = mes or today.month
    start_date = f"{y:04d}-{m:02d}-01"

    scope_where = ["u.is_active = TRUE", "u.role IN ('asesor', 'supervisor')"]
    params: list = [start_date]

    if current_user.role == "asesor":
        scope_where.append("u.id = %s::uuid")
        params.append(current_user.user_id)
    elif current_user.role == "supervisor":
        scope_where.append(
            "(u.id = %s::uuid OR u.id IN (SELECT asesor_id FROM crm.equipos WHERE supervisor_id = %s::uuid AND activo = TRUE))"
        )
        params.extend([current_user.user_id, current_user.user_id])

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"""
                WITH leads_mes AS (
                    SELECT
                        l.id, l.asesor_id, l.sla_15m_cumplido,
                        COALESCE(l.ficha_tecnica_completada, FALSE) AS ficha_ok,
                        LOWER(COALESCE(e.nombre, '')) AS estado_norm,
                        EXISTS (
                            SELECT 1 FROM crm.contactos c
                            WHERE c.lead_id = l.id
                              AND c.tipo_contacto NOT IN ('cambio_estado', 'cambio_fuente', 'sistema', 'reasignacion')
                        ) OR EXISTS (
                            SELECT 1 FROM crm.llamadas ll WHERE ll.lead_id = l.id
                        ) AS tiene_gestion,
                        EXISTS (SELECT 1 FROM crm.lead_documentos d WHERE d.lead_id = l.id) AS tiene_docs
                    FROM crm.leads l
                    LEFT JOIN crm.estados_lead e ON e.id = l.estado_id
                    WHERE l.activo = TRUE
                      AND l.asesor_id IS NOT NULL
                      AND DATE_TRUNC('month', l.created_at AT TIME ZONE 'America/Lima')::date = %s::date
                ),
                citas_mes AS (
                    SELECT
                        c.asesor_id,
                        COUNT(*)::int AS total_citas,
                        COUNT(*) FILTER (
                            WHERE ce.codigo = 'pendiente' AND c.fecha_cita < NOW() - INTERVAL '2 hours'
                        )::int AS citas_vencidas_sin_actualizar
                    FROM crm.contactos c
                    LEFT JOIN crm.cita_estados ce ON ce.id = c.cita_estado_id
                    WHERE c.fecha_cita IS NOT NULL
                      AND DATE_TRUNC('month', c.fecha_cita AT TIME ZONE 'America/Lima')::date = %s::date
                    GROUP BY c.asesor_id
                )
                SELECT
                    u.id::text AS asesor_id,
                    TRIM(COALESCE(u.first_name,'') || ' ' || COALESCE(u.last_name,'')) AS asesor_nombre,
                    u.role,
                    COUNT(lm.id)::int AS leads_asignados,
                    COUNT(lm.id) FILTER (WHERE lm.tiene_gestion)::int AS leads_gestionados,
                    COUNT(lm.id) FILTER (WHERE lm.sla_15m_cumplido = TRUE)::int AS sla_cumplidos,
                    COUNT(lm.id) FILTER (WHERE lm.ficha_ok)::int AS fichas_completas,
                    COUNT(lm.id) FILTER (WHERE lm.estado_norm ~ '(separac|venta concretad|matr|ganad|cierr)')::int AS cierres_y_sep,
                    COUNT(lm.id) FILTER (WHERE lm.estado_norm ~ '(separac|venta concretad|matr|ganad|cierr)' AND lm.tiene_docs)::int AS expedientes_con_docs,
                    COALESCE(cm.total_citas, 0)::int AS total_citas,
                    COALESCE(cm.citas_vencidas_sin_actualizar, 0)::int AS citas_sin_actualizar
                FROM auth.users u
                LEFT JOIN leads_mes lm ON lm.asesor_id = u.id
                LEFT JOIN citas_mes cm ON cm.asesor_id = u.id
                WHERE {' AND '.join(scope_where)}
                GROUP BY u.id, u.first_name, u.last_name, u.role, cm.total_citas, cm.citas_vencidas_sin_actualizar
                ORDER BY leads_asignados DESC, asesor_nombre
                """,
                [start_date] + params,
            )
            rows = cur.fetchall()

    evaluaciones = []
    for r in rows:
        leads = r["leads_asignados"] or 0
        pct_gestion = (r["leads_gestionados"] / leads) if leads > 0 else 1.0
        pct_sla = (r["sla_cumplidos"] / leads) if leads > 0 else 1.0
        pct_ficha = (r["fichas_completas"] / leads) if leads > 0 else 1.0
        citas = r["total_citas"] or 0
        pct_citas = ((citas - (r["citas_sin_actualizar"] or 0)) / citas) if citas > 0 else 1.0
        sep_cnt = r["cierres_y_sep"] or 0
        pct_docs = (r["expedientes_con_docs"] / sep_cnt) if sep_cnt > 0 else 1.0

        # Ponderación sumando 95% uso del CRM
        pts_gestion = round(pct_gestion * 25.0, 2)
        pts_sla = round(pct_sla * 20.0, 2)
        pts_ficha = round(pct_ficha * 20.0, 2)
        pts_citas = round(pct_citas * 15.0, 2)
        pts_docs = round(pct_docs * 15.0, 2)
        score_crm_95 = round(pts_gestion + pts_sla + pts_ficha + pts_citas + pts_docs, 2)

        evaluaciones.append({
            "asesor_id": r["asesor_id"],
            "asesor_nombre": r["asesor_nombre"],
            "role": r["role"],
            "leads_asignados": leads,
            "pct_gestion": round(pct_gestion * 100, 1),
            "pct_sla": round(pct_sla * 100, 1),
            "pct_ficha": round(pct_ficha * 100, 1),
            "pct_citas_al_dia": round(pct_citas * 100, 1),
            "pct_expedientes_docs": round(pct_docs * 100, 1),
            "desglose_95": {
                "gestion_25": pts_gestion,
                "sla_20": pts_sla,
                "ficha_20": pts_ficha,
                "citas_15": pts_citas,
                "documentos_15": pts_docs,
            },
            "score_uso_crm_95": score_crm_95,
            "nivel": "Sobresaliente" if score_crm_95 >= 82 else ("Satisfactorio" if score_crm_95 >= 65 else "Por Mejorar"),
        })

    evaluaciones.sort(key=lambda x: x["score_uso_crm_95"], reverse=True)
    return {"periodo": {"anio": y, "mes": m}, "items": evaluaciones}


@router.get("/comisiones")
def get_comisiones_gerencia(
    anio: Optional[int] = Query(None),
    mes: Optional[int] = Query(None),
    pct_asesor: float = Query(2.0, ge=0, le=20),
    pct_supervisor: float = Query(0.5, ge=0, le=10),
    current_user: TokenData = Depends(check_permission("gerencia.comisiones")),
):
    """Dashboard Gerencial de Comisiones (acceso restringido por permiso gerencia.comisiones)."""
    if current_user.role == "asesor" and not has_permission(current_user, "_all"):
        raise HTTPException(status_code=403, detail="Acceso restringido solo a Gerencia / Administración")

    today = date.today()
    y = anio or today.year
    m = mes or today.month

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT
                    COALESCE(NULLIF(TRIM(asesor), ''), 'Sin asignar') AS asesor,
                    COUNT(*) FILTER (WHERE tipo = 'cierre')::int AS ventas,
                    COUNT(*) FILTER (WHERE tipo = 'separacion')::int AS separaciones,
                    COALESCE(SUM(monto_numerico) FILTER (WHERE tipo = 'cierre'), 0)::float AS volumen_ventas,
                    COALESCE(SUM(monto_numerico) FILTER (WHERE tipo = 'separacion'), 0)::float AS volumen_separaciones
                FROM crm.separaciones_registros
                WHERE activo = TRUE AND anio = %s AND mes = %s
                GROUP BY COALESCE(NULLIF(TRIM(asesor), ''), 'Sin asignar')
                ORDER BY volumen_ventas DESC, ventas DESC
                """,
                (y, m),
            )
            items = []
            for r in cur.fetchall():
                vol = float(r["volumen_ventas"] or 0.0)
                com_asesor = round(vol * (pct_asesor / 100.0), 2)
                com_sup = round(vol * (pct_supervisor / 100.0), 2)
                items.append({
                    "asesor": r["asesor"],
                    "ventas": r["ventas"],
                    "separaciones": r["separaciones"],
                    "volumen_ventas": vol,
                    "volumen_separaciones": float(r["volumen_separaciones"] or 0.0),
                    "comision_asesor": com_asesor,
                    "comision_supervisor": com_sup,
                    "total_comisiones": round(com_asesor + com_sup, 2),
                })

    return {
        "periodo": {"anio": y, "mes": m},
        "parametros": {"pct_asesor": pct_asesor, "pct_supervisor": pct_supervisor},
        "totales": {
            "volumen_ventas": round(sum(i["volumen_ventas"] for i in items), 2),
            "comisiones_asesores": round(sum(i["comision_asesor"] for i in items), 2),
            "comisiones_supervisores": round(sum(i["comision_supervisor"] for i in items), 2),
            "total_comisiones": round(sum(i["total_comisiones"] for i in items), 2),
        },
        "items": items,
    }


@router.get("/recursos")
def list_recursos_comerciales(
    categoria: Optional[str] = Query(None),
    proyecto: Optional[str] = Query(None),
    current_user: TokenData = Depends(get_current_user),
):
    where = ["activo = TRUE"]
    params: list = []
    if categoria and categoria.strip():
        where.append("categoria = %s")
        params.append(categoria.strip().lower())
    if proyecto and proyecto.strip():
        where.append("LOWER(COALESCE(proyecto,'')) = LOWER(%s)")
        params.append(proyecto.strip())

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"""
                SELECT id, titulo, categoria, proyecto, descripcion, url,
                       archivo_nombre, archivo_mime, archivo_bytes,
                       (archivo_contenido IS NOT NULL) AS tiene_archivo,
                       orden, created_at::text AS created_at
                FROM crm.recursos_comerciales
                WHERE {' AND '.join(where)}
                ORDER BY orden, categoria, id DESC
                """,
                params,
            )
            return {"items": [dict(r) for r in cur.fetchall()]}


@router.post("/recursos", status_code=201)
async def create_recurso_comercial(
    titulo: str = Form(...),
    categoria: str = Form("brochure"),
    proyecto: Optional[str] = Form(None),
    descripcion: Optional[str] = Form(None),
    url: Optional[str] = Form(None),
    file: Optional[UploadFile] = File(None),
    user: TokenData = Depends(check_permission("catalogos.fuentes.manage", "admin")),
):
    cat = categoria.strip().lower()
    if cat not in ("brochure", "plano", "landing", "video", "tarifario", "otro"):
        raise HTTPException(status_code=400, detail="categoría inválida")

    file_bytes = None
    file_name = None
    file_mime = None
    file_size = None
    if file is not None:
        file_bytes = await file.read()
        if len(file_bytes) > MAX_RESOURCE_BYTES:
            raise HTTPException(status_code=400, detail="El archivo supera 15 MB")
        if file_bytes:
            file_name = file.filename
            file_mime = file.content_type or "application/octet-stream"
            file_size = len(file_bytes)
        else:
            file_bytes = None

    if not (url and url.strip()) and file_bytes is None:
        raise HTTPException(status_code=400, detail="Debe ingresar una URL o adjuntar un archivo")

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                INSERT INTO crm.recursos_comerciales (
                    titulo, categoria, proyecto, descripcion, url,
                    archivo_nombre, archivo_mime, archivo_bytes, archivo_contenido, created_by
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s::uuid)
                RETURNING id, titulo, categoria, proyecto, url, archivo_nombre
                """,
                (
                    titulo.strip(), cat, proyecto.strip() if proyecto else None,
                    descripcion.strip() if descripcion else None,
                    url.strip() if url else None,
                    file_name, file_mime, file_size, file_bytes, user.user_id,
                ),
            )
            created = dict(cur.fetchone())
        conn.commit()
    return created


@router.get("/recursos/{recurso_id}/archivo")
def download_recurso_archivo(recurso_id: int, current_user: TokenData = Depends(get_current_user)):
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                "SELECT archivo_nombre, archivo_mime, archivo_contenido FROM crm.recursos_comerciales WHERE id = %s AND activo = TRUE",
                (recurso_id,),
            )
            r = cur.fetchone()
            if not r or not r.get("archivo_contenido"):
                raise HTTPException(status_code=404, detail="Archivo no encontrado")
    return Response(
        content=bytes(r["archivo_contenido"]),
        media_type=r["archivo_mime"] or "application/octet-stream",
        headers={"Content-Disposition": f'inline; filename="{r["archivo_nombre"]}"'},
    )


@router.delete("/recursos/{recurso_id}")
def delete_recurso_comercial(
    recurso_id: int,
    user: TokenData = Depends(check_permission("catalogos.fuentes.manage", "admin")),
):
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute("UPDATE crm.recursos_comerciales SET activo = FALSE WHERE id = %s RETURNING id", (recurso_id,))
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail="Recurso no encontrado")
        conn.commit()
    return {"message": "Recurso eliminado"}
