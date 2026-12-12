"""
estrategias_roi.py — ROI por Estrategia Comercial, Evaluación Mensual CRM (95%),
Comisiones Gerenciales y Recursos Comerciales.
"""
from __future__ import annotations

import calendar
import logging
import os
from datetime import date
from pathlib import Path
import re
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, Response
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel, Field

from app.auth.jwt import get_current_user, require_supervisor_or_admin
from app.auth.permissions import check_permission, has_permission
from app.auth.schemas import TokenData
from app.database import get_db

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/estrategias-roi", tags=["ROI, Evaluación CRM y Recursos"])

MAX_RESOURCE_BYTES = 100 * 1024 * 1024  # 100 MB por archivo de recurso comercial
UPLOADS_RECURSOS_DIR = Path(os.environ.get("UPLOADS_RESPALDO_DIR", "/app/uploads_respaldo")) / "Recursos"


class InversionCreateIn(BaseModel):
    anio: int = Field(..., ge=2020, le=2100)
    mes: int = Field(..., ge=1, le=12)
    estrategia: str = Field(..., min_length=1, max_length=150)
    fuente_id: Optional[int] = None
    campana: Optional[str] = None
    moneda: str = "PEN"
    monto_invertido: float = Field(..., ge=0)
    ingreso_manual: Optional[float] = Field(None, ge=0)
    separaciones_manual: Optional[int] = Field(None, ge=0)
    ventas_manual: Optional[int] = Field(None, ge=0)
    notas: Optional[str] = None


class EvaluacionSupervisorIn(BaseModel):
    anio: int = Field(..., ge=2020, le=2100)
    mes: int = Field(..., ge=1, le=12)
    asesor_id: str
    nota_supervisor_5: float = Field(..., ge=0, le=5)
    comentarios: Optional[str] = None


def _norm_strategy_key(name: Optional[str]) -> str:
    return (name or "").strip().lower()


def _resolve_canonical_bucket(raw_name: Optional[str], lead_fuente: Optional[str], existing_keys: set[str]) -> str:
    """Atribuye primero a la fuente del lead si existe; sino normaliza alias comunes (facebook->fb, instagram->ig)."""
    if lead_fuente and lead_fuente.strip():
        return lead_fuente.strip().lower()
    raw = _norm_strategy_key(raw_name)
    if not raw:
        return "sin estrategia"
    alias_map = {
        "facebook": "fb",
        "facebook ads": "fb",
        "meta ads": "fb",
        "meta": "fb",
        "instagram": "ig",
        "instagram ads": "ig",
        "tik tok": "tiktok",
        "tiktok ads": "tiktok",
    }
    if raw in existing_keys:
        return raw
    mapped = alias_map.get(raw)
    if mapped and mapped in existing_keys:
        return mapped
    return raw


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
                       i.monto_invertido::float AS monto_invertido,
                       i.ingreso_manual::float AS ingreso_manual,
                       i.separaciones_manual,
                       i.ventas_manual,
                       COALESCE(i.origen_inversion, 'manual') AS origen_inversion,
                       i.notas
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
                    MIN(f.id) AS fuente_id,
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

            known_keys = set(lead_stats.keys()) | {_norm_strategy_key(r["estrategia"]) for r in inversiones}

            # Separaciones del mes (con atribución por lead_id -> fuente si existe)
            cur.execute(
                """
                SELECT
                    sr.tipo,
                    sr.estrategia,
                    sr.monto_numerico::float AS monto_numerico,
                    f.nombre AS lead_fuente_nombre
                FROM crm.separaciones_registros sr
                LEFT JOIN crm.leads l ON l.id = sr.lead_id
                LEFT JOIN crm.fuentes f ON f.id = l.fuente_id
                WHERE sr.activo = TRUE AND sr.anio = %s AND sr.mes = %s
                """,
                (y, m),
            )
            sep_agg: dict[str, dict] = {}
            for sr in cur.fetchall():
                bkey = _resolve_canonical_bucket(sr.get("estrategia"), sr.get("lead_fuente_nombre"), known_keys)
                slot = sep_agg.setdefault(bkey, {
                    "est_key": sr.get("lead_fuente_nombre") or sr.get("estrategia") or bkey,
                    "sep_registros": 0,
                    "venta_registros": 0,
                    "monto_separaciones": 0.0,
                    "monto_ventas_sep": 0.0,
                })
                monto = float(sr.get("monto_numerico") or 0.0)
                if sr.get("tipo") == "cierre":
                    slot["venta_registros"] += 1
                    slot["monto_ventas_sep"] += monto
                else:
                    slot["sep_registros"] += 1
                    slot["monto_separaciones"] += monto

            # Cierres de lotes (crm.cierres_lotes_registros) con monto_total y lead_id -> fuente
            cur.execute(
                """
                SELECT
                    cl.estrategia,
                    cl.monto_total::float AS monto_total,
                    cl.moneda,
                    cl.tipo_cambio::float AS tipo_cambio,
                    f.nombre AS lead_fuente_nombre
                FROM crm.cierres_lotes_registros cl
                LEFT JOIN crm.leads l ON l.id = cl.lead_id
                LEFT JOIN crm.fuentes f ON f.id = l.fuente_id
                WHERE cl.activo = TRUE AND cl.anio = %s AND cl.mes = %s
                """,
                (y, m),
            )
            cierre_agg: dict[str, dict] = {}
            for cl in cur.fetchall():
                bkey = _resolve_canonical_bucket(cl.get("estrategia"), cl.get("lead_fuente_nombre"), known_keys)
                slot = cierre_agg.setdefault(bkey, {
                    "est_key": cl.get("lead_fuente_nombre") or cl.get("estrategia") or bkey,
                    "cierres_cnt": 0,
                    "monto_cierres": 0.0,
                })
                monto = float(cl.get("monto_total") or 0.0)
                if (cl.get("moneda") or "").upper() in ("DOLARES", "USD") and monto > 0:
                    tc = float(cl.get("tipo_cambio") or 3.75)
                    monto = round(monto * tc, 2)
                slot["cierres_cnt"] += 1
                slot["monto_cierres"] += monto

    inv_map = {_norm_strategy_key(r["estrategia"]): r for r in inversiones}
    all_keys = sorted(set(inv_map.keys()) | set(lead_stats.keys()) | set(sep_agg.keys()) | set(cierre_agg.keys()))

    rows = []
    for k in all_keys:
        inv = inv_map.get(k)
        ld = lead_stats.get(k, {})
        sp = sep_agg.get(k, {})
        cl = cierre_agg.get(k, {})

        display_name = (
            (inv or {}).get("estrategia")
            or ld.get("estrategia_key")
            or sp.get("est_key")
            or cl.get("est_key")
            or k.title()
        )
        monto_inv = float((inv or {}).get("monto_invertido") or 0.0)
        leads_cnt = int(ld.get("total_leads") or 0)
        citas_cnt = int(ld.get("leads_con_cita") or 0)

        sep_crm = max(int(ld.get("leads_separacion") or 0), int(sp.get("sep_registros") or 0))
        ventas_crm = max(
            int(ld.get("leads_venta") or 0),
            int(sp.get("venta_registros") or 0),
            int(cl.get("cierres_cnt") or 0),
        )
        sep_cnt = int(inv["separaciones_manual"]) if (inv and inv.get("separaciones_manual") is not None) else sep_crm
        ventas_cnt = int(inv["ventas_manual"]) if (inv and inv.get("ventas_manual") is not None) else ventas_crm

        ingreso_cierres = float(cl.get("monto_cierres") or 0.0)
        ingreso_ventas_sep = float(sp.get("monto_ventas_sep") or 0.0)
        ingreso_sep = float(sp.get("monto_separaciones") or 0.0)
        ingreso_crm = round(max(ingreso_cierres, ingreso_ventas_sep) or ingreso_sep, 2)

        es_ingreso_manual = bool(inv and inv.get("ingreso_manual") is not None)
        ingreso_total = round(float(inv["ingreso_manual"]), 2) if es_ingreso_manual else ingreso_crm

        cpl = round(monto_inv / leads_cnt, 2) if leads_cnt > 0 and monto_inv > 0 else 0.0
        cac = round(monto_inv / ventas_cnt, 2) if ventas_cnt > 0 and monto_inv > 0 else 0.0
        roi_pct = round(((ingreso_total - monto_inv) / monto_inv) * 100.0, 1) if monto_inv > 0 else 0.0

        rows.append({
            "inversion_id": (inv or {}).get("id"),
            "estrategia": display_name,
            "fuente_id": (inv or {}).get("fuente_id") or ld.get("fuente_id"),
            "moneda": (inv or {}).get("moneda") or "PEN",
            "monto_invertido": monto_inv,
            "origen_inversion": (inv or {}).get("origen_inversion") or "manual",
            "leads": leads_cnt,
            "citas": citas_cnt,
            "separaciones": sep_cnt,
            "separaciones_manual": (inv or {}).get("separaciones_manual"),
            "ventas": ventas_cnt,
            "ventas_manual": (inv or {}).get("ventas_manual"),
            "ingreso_crm": ingreso_crm,
            "ingreso_manual": (inv or {}).get("ingreso_manual"),
            "es_ingreso_manual": es_ingreso_manual,
            "ingreso_total": ingreso_total,
            "ingreso_ventas": round(max(ingreso_cierres, ingreso_ventas_sep), 2),
            "ingreso_separaciones": round(ingreso_sep, 2),
            "cpl": cpl,
            "cac": cac,
            "roi_pct": roi_pct,
            "notas": (inv or {}).get("notas") or "",
        })

    rows.sort(key=lambda x: (-x["monto_invertido"], -x["ingreso_total"], -x["ventas"], -x["leads"]))
    total_inv = round(sum(r["monto_invertido"] for r in rows), 2)
    total_ing = round(sum(r["ingreso_total"] for r in rows), 2)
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
    est_clean = data.estrategia.strip()
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT id FROM crm.estrategias_inversion
                WHERE anio = %s AND mes = %s AND LOWER(TRIM(estrategia)) = LOWER(TRIM(%s))
                LIMIT 1
                """,
                (data.anio, data.mes, est_clean),
            )
            existing = cur.fetchone()
            if existing:
                cur.execute(
                    """
                    UPDATE crm.estrategias_inversion
                    SET fuente_id = COALESCE(%s, fuente_id),
                        campana = COALESCE(%s, campana),
                        moneda = %s,
                        monto_invertido = %s,
                        ingreso_manual = %s,
                        separaciones_manual = %s,
                        ventas_manual = %s,
                        origen_inversion = 'manual',
                        notas = %s,
                        updated_at = NOW()
                    WHERE id = %s
                    RETURNING id, anio, mes, estrategia, moneda,
                              monto_invertido::float AS monto_invertido,
                              ingreso_manual::float AS ingreso_manual,
                              separaciones_manual, ventas_manual
                    """,
                    (
                        data.fuente_id, data.campana, mon,
                        data.monto_invertido, data.ingreso_manual,
                        data.separaciones_manual, data.ventas_manual,
                        data.notas, existing["id"],
                    ),
                )
            else:
                cur.execute(
                    """
                    INSERT INTO crm.estrategias_inversion (
                        anio, mes, estrategia, fuente_id, campana, moneda,
                        monto_invertido, ingreso_manual, separaciones_manual, ventas_manual,
                        origen_inversion, notas, created_by
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'manual', %s, %s::uuid)
                    RETURNING id, anio, mes, estrategia, moneda,
                              monto_invertido::float AS monto_invertido,
                              ingreso_manual::float AS ingreso_manual,
                              separaciones_manual, ventas_manual
                    """,
                    (
                        data.anio, data.mes, est_clean, data.fuente_id,
                        data.campana, mon, data.monto_invertido,
                        data.ingreso_manual, data.separaciones_manual, data.ventas_manual,
                        data.notas, user.user_id,
                    ),
                )
            row = dict(cur.fetchone())
        conn.commit()
    return row


class SyncAdsIn(BaseModel):
    anio: int = Field(..., ge=2020, le=2100)
    mes: int = Field(..., ge=1, le=12)


@router.post("/sync-ads")
def sync_ads_spend(
    data: SyncAdsIn,
    user: TokenData = Depends(check_permission("dashboards.view", "admin")),
):
    """Consulta el gasto real en Meta Ads y TikTok Ads para el mes y lo carga en estrategias_inversion."""
    from app.services.integrations import credentials_repo, meta_service, tiktok_service

    last_day = calendar.monthrange(data.anio, data.mes)[1]
    fecha_desde = f"{data.anio:04d}-{data.mes:02d}-01"
    fecha_hasta = f"{data.anio:04d}-{data.mes:02d}-{last_day:02d}"

    synced: list[dict] = []
    warnings: list[str] = []

    meta_ad_account_id = credentials_repo.get_plaintext("meta", "ad_account_id")
    meta_token = credentials_repo.get_plaintext("meta", "ads_access_token")
    if meta_ad_account_id and meta_token:
        try:
            insights = meta_service.fetch_campaign_insights(fecha_desde, fecha_hasta, meta_ad_account_id, meta_token)
            meta_spend = float((insights.get("global") or {}).get("spend") or 0.0)
            if meta_spend > 0:
                synced.append({"plataforma": "Meta Ads", "estrategia": "fb", "spend": round(meta_spend, 2)})
            else:
                warnings.append("Meta Ads no reportó gasto para ese período.")
        except Exception as exc:  # noqa: BLE001
            warnings.append(f"Error consultando Meta Ads: {exc}")
    else:
        warnings.append("Meta Ads no tiene ad_account_id / ads_access_token configurados.")

    tk_token = None
    tk_adv_id = None
    for c in credentials_repo.list_credentials("tiktok"):
        if c["key"] == "access_token" and c["has_value"]:
            tk_token = credentials_repo.get_plaintext("tiktok", "access_token", c["account_id"])
            tk_adv_id = c["account_id"]
            break
    if tk_token and tk_adv_id:
        try:
            tk_insights = tiktok_service.fetch_campaign_insights(fecha_desde, fecha_hasta, tk_adv_id, tk_token)
            tk_spend = float((tk_insights.get("global") or {}).get("spend") or 0.0)
            if tk_spend > 0:
                synced.append({"plataforma": "TikTok Ads", "estrategia": "tiktok", "spend": round(tk_spend, 2)})
            else:
                warnings.append("TikTok Ads no reportó gasto para ese período.")
        except Exception as exc:  # noqa: BLE001
            warnings.append(f"Error consultando TikTok Ads: {exc}")
    else:
        warnings.append("TikTok Ads no tiene access_token / advertiser_id configurados.")

    if synced:
        with get_db() as conn:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                for item in synced:
                    est = item["estrategia"]
                    cur.execute(
                        "SELECT id, nombre FROM crm.fuentes WHERE activo = TRUE AND LOWER(TRIM(nombre)) = LOWER(%s) LIMIT 1",
                        (est,),
                    )
                    f_row = cur.fetchone()
                    est_name = f_row["nombre"] if f_row else est
                    f_id = f_row["id"] if f_row else None

                    cur.execute(
                        "SELECT id FROM crm.estrategias_inversion WHERE anio = %s AND mes = %s AND LOWER(TRIM(estrategia)) = LOWER(%s) LIMIT 1",
                        (data.anio, data.mes, est_name),
                    )
                    ex = cur.fetchone()
                    if ex:
                        cur.execute(
                            """
                            UPDATE crm.estrategias_inversion
                            SET monto_invertido = %s,
                                origen_inversion = 'ads_sync',
                                fuente_id = COALESCE(%s, fuente_id),
                                updated_at = NOW()
                            WHERE id = %s
                            """,
                            (item["spend"], f_id, ex["id"]),
                        )
                    else:
                        cur.execute(
                            """
                            INSERT INTO crm.estrategias_inversion (
                                anio, mes, estrategia, fuente_id, moneda, monto_invertido, origen_inversion, notas, created_by
                            )
                            VALUES (%s, %s, %s, %s, 'PEN', %s, 'ads_sync', %s, %s::uuid)
                            """,
                            (data.anio, data.mes, est_name, f_id, item["spend"], f"Sincronizado desde {item['plataforma']}", user.user_id),
                        )
            conn.commit()

    return {
        "periodo": {"anio": data.anio, "mes": data.mes, "fecha_desde": fecha_desde, "fecha_hasta": fecha_hasta},
        "synced": synced,
        "warnings": warnings,
    }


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
    params: list = [start_date, start_date, y, m]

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
                    COALESCE(cm.citas_vencidas_sin_actualizar, 0)::int AS citas_sin_actualizar,
                    ev.nota_supervisor_5::float AS nota_supervisor_5,
                    ev.comentarios AS evaluacion_comentarios,
                    TRIM(COALESCE(ue.first_name,'') || ' ' || COALESCE(ue.last_name,'')) AS evaluado_por_nombre,
                    ev.updated_at::text AS evaluacion_updated_at
                FROM auth.users u
                LEFT JOIN leads_mes lm ON lm.asesor_id = u.id
                LEFT JOIN citas_mes cm ON cm.asesor_id = u.id
                LEFT JOIN crm.evaluaciones_asesores ev ON ev.anio = %s AND ev.mes = %s AND ev.asesor_id = u.id
                LEFT JOIN auth.users ue ON ue.id = ev.evaluado_por
                WHERE {' AND '.join(scope_where)}
                GROUP BY u.id, u.first_name, u.last_name, u.role, cm.total_citas, cm.citas_vencidas_sin_actualizar,
                         ev.nota_supervisor_5, ev.comentarios, ue.first_name, ue.last_name, ev.updated_at
                ORDER BY leads_asignados DESC, asesor_nombre
                """,
                params,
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

        pts_gestion = round(pct_gestion * 25.0, 2)
        pts_sla = round(pct_sla * 20.0, 2)
        pts_ficha = round(pct_ficha * 20.0, 2)
        pts_citas = round(pct_citas * 15.0, 2)
        pts_docs = round(pct_docs * 15.0, 2)
        score_crm_95 = round(pts_gestion + pts_sla + pts_ficha + pts_citas + pts_docs, 2)
        nota_sup = float(r["nota_supervisor_5"]) if r.get("nota_supervisor_5") is not None else None
        score_total_100 = round(score_crm_95 + (nota_sup if nota_sup is not None else 0.0), 2)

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
            "nota_supervisor_5": nota_sup,
            "supervisor_evaluado": nota_sup is not None,
            "score_total_100": score_total_100,
            "comentarios": r.get("evaluacion_comentarios"),
            "evaluado_por_nombre": r.get("evaluado_por_nombre"),
            "evaluacion_updated_at": r.get("evaluacion_updated_at"),
            "nivel": "Sobresaliente" if score_total_100 >= 85 else ("Satisfactorio" if score_total_100 >= 68 else "Por Mejorar"),
        })

    evaluaciones.sort(key=lambda x: x["score_total_100"], reverse=True)
    return {"periodo": {"anio": y, "mes": m}, "items": evaluaciones}


@router.post("/evaluacion-crm/supervisor")
def save_evaluacion_supervisor(
    data: EvaluacionSupervisorIn,
    current_user: TokenData = Depends(require_supervisor_or_admin),
):
    """Guarda el 5% cualitativo del supervisor/gerencia y consolida la evaluación mensual del asesor."""
    if current_user.role == "supervisor" and data.asesor_id != current_user.user_id:
        with get_db() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT 1 FROM crm.equipos WHERE supervisor_id = %s::uuid AND asesor_id = %s::uuid AND activo = TRUE",
                    (current_user.user_id, data.asesor_id),
                )
                if not cur.fetchone():
                    raise HTTPException(status_code=403, detail="Solo puedes evaluar a asesores de tu equipo.")

    snapshot = get_evaluacion_mensual_crm(anio=data.anio, mes=data.mes, current_user=current_user)
    item = next((i for i in snapshot["items"] if i["asesor_id"] == data.asesor_id), None)
    nota_crm_95 = float(item["score_uso_crm_95"]) if item else 0.0
    total_100 = round(nota_crm_95 + float(data.nota_supervisor_5), 2)

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                INSERT INTO crm.evaluaciones_asesores (
                    anio, mes, asesor_id, nota_crm_95, nota_supervisor_5,
                    total_100, comentarios, evaluado_por
                )
                VALUES (%s, %s, %s::uuid, %s, %s, %s, %s, %s::uuid)
                ON CONFLICT (anio, mes, asesor_id) DO UPDATE SET
                    nota_crm_95 = EXCLUDED.nota_crm_95,
                    nota_supervisor_5 = EXCLUDED.nota_supervisor_5,
                    total_100 = EXCLUDED.total_100,
                    comentarios = EXCLUDED.comentarios,
                    evaluado_por = EXCLUDED.evaluado_por,
                    updated_at = NOW()
                RETURNING id, anio, mes, asesor_id::text AS asesor_id,
                          nota_crm_95::float, nota_supervisor_5::float, total_100::float,
                          comentarios, updated_at::text AS updated_at
                """,
                (
                    data.anio,
                    data.mes,
                    data.asesor_id,
                    nota_crm_95,
                    round(float(data.nota_supervisor_5), 2),
                    total_100,
                    data.comentarios.strip() if data.comentarios else None,
                    current_user.user_id,
                ),
            )
            saved = dict(cur.fetchone())
        conn.commit()
    return {"message": "Evaluación mensual registrada", "evaluacion": saved}


@router.get("/evaluacion-crm/asesor/{asesor_id}")
def get_evaluacion_historial_asesor(
    asesor_id: str,
    current_user: TokenData = Depends(get_current_user),
):
    """Historial mensual de evaluaciones guardadas para auditoría en el perfil del asesor."""
    if current_user.role == "asesor" and current_user.user_id != asesor_id:
        raise HTTPException(status_code=403, detail="Solo puedes consultar tu propio historial")
    if current_user.role == "supervisor" and current_user.user_id != asesor_id:
        with get_db() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT 1 FROM crm.equipos WHERE supervisor_id = %s::uuid AND asesor_id = %s::uuid AND activo = TRUE",
                    (current_user.user_id, asesor_id),
                )
                if not cur.fetchone():
                    raise HTTPException(status_code=403, detail="El asesor no pertenece a tu equipo")

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT ev.id, ev.anio, ev.mes, ev.nota_crm_95::float, ev.nota_supervisor_5::float,
                       ev.total_100::float, ev.comentarios, ev.updated_at::text AS updated_at,
                       TRIM(COALESCE(ue.first_name,'') || ' ' || COALESCE(ue.last_name,'')) AS evaluado_por_nombre
                FROM crm.evaluaciones_asesores ev
                LEFT JOIN auth.users ue ON ue.id = ev.evaluado_por
                WHERE ev.asesor_id = %s::uuid
                ORDER BY ev.anio DESC, ev.mes DESC
                LIMIT 24
                """,
                (asesor_id,),
            )
            return {"asesor_id": asesor_id, "items": [dict(r) for r in cur.fetchall()]}


@router.get("/comisiones")
def get_comisiones_gerencia(
    anio: Optional[int] = Query(None),
    mes: Optional[int] = Query(None),
    pct_asesor: float = Query(2.0, ge=0, le=20),
    pct_segunda_voz: float = Query(1.0, ge=0, le=20),
    pct_supervisor: float = Query(0.5, ge=0, le=10),
    solo_validadas: bool = Query(True),
    current_user: TokenData = Depends(check_permission("gerencia.comisiones")),
):
    """Dashboard Gerencial de Comisiones (valida expediente aprobado por Legal y diferencia Cierre autónomo vs Con segunda voz)."""
    if current_user.role == "asesor" and not has_permission(current_user, "_all"):
        raise HTTPException(status_code=403, detail="Acceso restringido solo a Gerencia / Administración")

    today = date.today()
    y = anio or today.year
    m = mes or today.month

    legal_filter = "AND (sr.tipo <> 'cierre' OR l.legal_estado = 'aprobado')" if solo_validadas else ""

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"""
                SELECT
                    COALESCE(NULLIF(TRIM(sr.asesor), ''), 'Sin asignar') AS asesor,
                    COUNT(*) FILTER (WHERE sr.tipo = 'cierre')::int AS ventas,
                    COUNT(*) FILTER (WHERE sr.tipo = 'cierre' AND COALESCE(l.tipo_cierre, '') <> 'Con segunda voz')::int AS ventas_autonomas,
                    COUNT(*) FILTER (WHERE sr.tipo = 'cierre' AND l.tipo_cierre = 'Con segunda voz')::int AS ventas_segunda_voz,
                    COUNT(*) FILTER (WHERE sr.tipo = 'separacion')::int AS separaciones,
                    COALESCE(SUM(sr.monto_numerico) FILTER (WHERE sr.tipo = 'cierre'), 0)::float AS volumen_ventas,
                    COALESCE(SUM(sr.monto_numerico) FILTER (WHERE sr.tipo = 'cierre' AND COALESCE(l.tipo_cierre, '') <> 'Con segunda voz'), 0)::float AS volumen_autonomo,
                    COALESCE(SUM(sr.monto_numerico) FILTER (WHERE sr.tipo = 'cierre' AND l.tipo_cierre = 'Con segunda voz'), 0)::float AS volumen_segunda_voz,
                    COALESCE(SUM(sr.monto_numerico) FILTER (WHERE sr.tipo = 'separacion'), 0)::float AS volumen_separaciones
                FROM crm.separaciones_registros sr
                LEFT JOIN crm.lotes_inventario li ON li.id = sr.lote_id
                LEFT JOIN crm.leads l ON l.id = COALESCE(sr.lead_id, li.lead_id)
                WHERE sr.activo = TRUE AND sr.anio = %s AND sr.mes = %s {legal_filter}
                GROUP BY COALESCE(NULLIF(TRIM(sr.asesor), ''), 'Sin asignar')
                ORDER BY volumen_ventas DESC, ventas DESC
                """,
                (y, m),
            )
            items = []
            for r in cur.fetchall():
                vol = float(r["volumen_ventas"] or 0.0)
                vol_aut = float(r["volumen_autonomo"] or 0.0)
                vol_sv = float(r["volumen_segunda_voz"] or 0.0)
                com_aut = round(vol_aut * (pct_asesor / 100.0), 2)
                com_sv = round(vol_sv * (pct_segunda_voz / 100.0), 2)
                com_asesor = round(com_aut + com_sv, 2)
                com_sup = round(vol * (pct_supervisor / 100.0), 2)
                items.append({
                    "asesor": r["asesor"],
                    "ventas": r["ventas"],
                    "ventas_autonomas": r["ventas_autonomas"],
                    "ventas_segunda_voz": r["ventas_segunda_voz"],
                    "separaciones": r["separaciones"],
                    "volumen_ventas": vol,
                    "volumen_autonomo": vol_aut,
                    "volumen_segunda_voz": vol_sv,
                    "volumen_separaciones": float(r["volumen_separaciones"] or 0.0),
                    "comision_asesor": com_asesor,
                    "comision_supervisor": com_sup,
                    "total_comisiones": round(com_asesor + com_sup, 2),
                })

            cur.execute(
                """
                SELECT
                    COUNT(*) FILTER (WHERE sr.tipo = 'cierre' AND COALESCE(l.legal_estado, 'sin_enviar') <> 'aprobado')::int AS pendientes_count,
                    COALESCE(SUM(sr.monto_numerico) FILTER (WHERE sr.tipo = 'cierre' AND COALESCE(l.legal_estado, 'sin_enviar') <> 'aprobado'), 0)::float AS pendientes_volumen
                FROM crm.separaciones_registros sr
                LEFT JOIN crm.lotes_inventario li ON li.id = sr.lote_id
                LEFT JOIN crm.leads l ON l.id = COALESCE(sr.lead_id, li.lead_id)
                WHERE sr.activo = TRUE AND sr.anio = %s AND sr.mes = %s
                """,
                (y, m),
            )
            pend = dict(cur.fetchone() or {})

    return {
        "periodo": {"anio": y, "mes": m},
        "parametros": {
            "pct_asesor": pct_asesor,
            "pct_segunda_voz": pct_segunda_voz,
            "pct_supervisor": pct_supervisor,
            "solo_validadas": solo_validadas,
        },
        "pendientes_legal": {
            "cantidad": pend.get("pendientes_count", 0),
            "volumen": float(pend.get("pendientes_volumen", 0.0) or 0.0),
        },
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
                       (archivo_contenido IS NOT NULL OR storage_path IS NOT NULL) AS tiene_archivo,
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
    if cat not in ("brochure", "plano", "landing", "video", "tarifario", "speech", "otro"):
        raise HTTPException(status_code=400, detail="categoría inválida")

    file_bytes = None
    file_name = None
    file_mime = None
    file_size = None
    storage_path = None
    if file is not None:
        file_bytes = await file.read()
        if len(file_bytes) > MAX_RESOURCE_BYTES:
            raise HTTPException(status_code=400, detail="El archivo supera 100 MB")
        if file_bytes:
            file_name = file.filename
            file_mime = file.content_type or "application/octet-stream"
            file_size = len(file_bytes)
        else:
            file_bytes = None

    if not (url and url.strip()) and file_bytes is None:
        if cat in ("speech", "otro") and descripcion and descripcion.strip():
            pass
        else:
            raise HTTPException(
                status_code=400,
                detail="Debe ingresar una URL, adjuntar un archivo o escribir el texto del Speech en la descripción.",
            )

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT nextval(pg_get_serial_sequence('crm.recursos_comerciales', 'id')) AS nid")
            new_id = int(cur.fetchone()["nid"])

            if file_bytes is not None:
                UPLOADS_RECURSOS_DIR.mkdir(parents=True, exist_ok=True)
                safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", (file_name or "recurso.bin").strip())[:120] or "recurso.bin"
                dest = UPLOADS_RECURSOS_DIR / f"REC-{new_id:05d}_{safe_name}"
                dest.write_bytes(file_bytes)
                storage_path = str(dest)

            cur.execute(
                """
                INSERT INTO crm.recursos_comerciales (
                    id, titulo, categoria, proyecto, descripcion, url,
                    archivo_nombre, archivo_mime, archivo_bytes, archivo_contenido, storage_path, created_by
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, NULL, %s, %s::uuid)
                RETURNING id, titulo, categoria, proyecto, url, archivo_nombre
                """,
                (
                    new_id,
                    titulo.strip(), cat, proyecto.strip() if proyecto else None,
                    descripcion.strip() if descripcion else None,
                    url.strip() if url else None,
                    file_name, file_mime, file_size, storage_path, user.user_id,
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
                "SELECT archivo_nombre, archivo_mime, archivo_contenido, storage_path FROM crm.recursos_comerciales WHERE id = %s AND activo = TRUE",
                (recurso_id,),
            )
            r = cur.fetchone()
            if not r:
                raise HTTPException(status_code=404, detail="Archivo no encontrado")
    sp = r.get("storage_path")
    if sp and Path(sp).is_file():
        return FileResponse(
            path=sp,
            media_type=r["archivo_mime"] or "application/octet-stream",
            filename=r["archivo_nombre"] or "recurso",
            content_disposition_type="inline",
        )
    if r.get("archivo_contenido") is not None:
        return Response(
            content=bytes(r["archivo_contenido"]),
            media_type=r["archivo_mime"] or "application/octet-stream",
            headers={"Content-Disposition": f'inline; filename="{r["archivo_nombre"]}"'},
        )
    raise HTTPException(status_code=404, detail="Archivo no encontrado")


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
