"""
lotes_cotizador.py — Inventario Total de Lotes por Proyecto y Cotizador Inmobiliario.

Permite administrar la disponibilidad de lotes (Disponible / Separado / Vendido / Bloqueado),
importar inventario por Excel, y emitir cotizaciones vinculadas a leads/expedientes.
"""
from __future__ import annotations

import io
import logging
import math
import uuid
from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import HTMLResponse
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel, Field

from app.auth.jwt import get_current_user
from app.auth.permissions import check_permission, has_permission
from app.auth.schemas import TokenData
from app.database import get_db

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/lotes-inventario", tags=["Inventario de Lotes y Cotizador"])


class LoteCreateIn(BaseModel):
    proyecto: str = Field(..., min_length=1)
    manzana: str = ""
    lote: str = Field(..., min_length=1)
    etapa: Optional[str] = None
    area_m2: Optional[float] = None
    moneda: str = "PEN"
    precio_lista: float = Field(0, ge=0)
    inicial_minima_pct: float = Field(10.0, ge=0, le=100)
    estado: str = "disponible"
    lead_id: Optional[int] = None
    observaciones: Optional[str] = None


class LoteUpdateIn(BaseModel):
    proyecto: Optional[str] = None
    manzana: Optional[str] = None
    lote: Optional[str] = None
    etapa: Optional[str] = None
    area_m2: Optional[float] = None
    moneda: Optional[str] = None
    precio_lista: Optional[float] = None
    inicial_minima_pct: Optional[float] = None
    estado: Optional[str] = None
    lead_id: Optional[int] = None
    observaciones: Optional[str] = None


class CotizacionIn(BaseModel):
    lead_id: Optional[int] = None
    lote_id: Optional[int] = None
    proyecto: str
    manzana: Optional[str] = ""
    lote: Optional[str] = ""
    area_m2: Optional[float] = None
    moneda: str = "PEN"
    precio_lista: float = Field(..., gt=0)
    descuento: float = Field(0, ge=0)
    cuota_inicial: float = Field(0, ge=0)
    plazo_meses: int = Field(12, ge=1, le=240)
    tasa_interes_anual: float = Field(0, ge=0, le=100)
    vigencia_dias: int = Field(7, ge=1, le=60)
    observaciones: Optional[str] = None


def _can_manage_lotes(user: TokenData) -> bool:
    return user.role == "admin" or has_permission(user, "lotes.manage")


def _calc_cuota_mensual(principal: float, plazo_meses: int, tasa_anual: float) -> float:
    if principal <= 0 or plazo_meses <= 0:
        return 0.0
    if tasa_anual <= 0:
        return round(principal / plazo_meses, 2)
    tem = (tasa_anual / 100.0) / 12.0
    factor = math.pow(1 + tem, plazo_meses)
    return round(principal * (tem * factor) / (factor - 1), 2)


@router.get("/resumen")
def get_inventario_resumen(current_user: TokenData = Depends(get_current_user)):
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT
                    proyecto,
                    COUNT(*)::int AS total,
                    COUNT(*) FILTER (WHERE estado = 'disponible')::int AS disponibles,
                    COUNT(*) FILTER (WHERE estado = 'separado')::int AS separados,
                    COUNT(*) FILTER (WHERE estado = 'vendido')::int AS vendidos,
                    COUNT(*) FILTER (WHERE estado = 'bloqueado')::int AS bloqueados,
                    COALESCE(SUM(precio_lista) FILTER (WHERE estado = 'disponible'), 0)::float AS valor_disponible,
                    COALESCE(SUM(precio_lista), 0)::float AS valor_total
                FROM crm.lotes_inventario
                WHERE activo = TRUE
                GROUP BY proyecto
                ORDER BY proyecto
                """
            )
            por_proyecto = [dict(r) for r in cur.fetchall()]

    totals = {
        "total": sum(p["total"] for p in por_proyecto),
        "disponibles": sum(p["disponibles"] for p in por_proyecto),
        "separados": sum(p["separados"] for p in por_proyecto),
        "vendidos": sum(p["vendidos"] for p in por_proyecto),
        "bloqueados": sum(p["bloqueados"] for p in por_proyecto),
        "valor_disponible": round(sum(p["valor_disponible"] for p in por_proyecto), 2),
    }
    return {"totales": totals, "por_proyecto": por_proyecto}


@router.get("")
def list_lotes_inventario(
    proyecto: Optional[str] = Query(None),
    estado: Optional[str] = Query(None),
    manzana: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    current_user: TokenData = Depends(get_current_user),
):
    where = ["l.activo = TRUE"]
    params: list = []
    if proyecto and proyecto.strip():
        where.append("LOWER(l.proyecto) = LOWER(%s)")
        params.append(proyecto.strip())
    if estado and estado.strip():
        where.append("l.estado = %s")
        params.append(estado.strip().lower())
    if manzana and manzana.strip():
        where.append("LOWER(COALESCE(l.manzana,'')) = LOWER(%s)")
        params.append(manzana.strip())
    if search and search.strip():
        pat = f"%{search.strip()}%"
        where.append("(l.proyecto ILIKE %s OR COALESCE(l.manzana,'') ILIKE %s OR l.lote ILIKE %s)")
        params.extend([pat, pat, pat])

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"""
                SELECT
                    l.id, l.proyecto, l.manzana, l.lote, l.etapa,
                    l.area_m2::float AS area_m2, l.moneda,
                    l.precio_lista::float AS precio_lista,
                    l.inicial_minima_pct::float AS inicial_minima_pct,
                    l.estado, l.lead_id, l.asesor_id::text AS asesor_id,
                    TRIM(COALESCE(ua.first_name,'') || ' ' || COALESCE(ua.last_name,'')) AS asesor_nombre,
                    TRIM(COALESCE(ld.nombres,'') || ' ' || COALESCE(ld.apellidos,'')) AS cliente_nombre,
                    l.fecha_separacion::text AS fecha_separacion,
                    l.fecha_venta::text AS fecha_venta,
                    l.observaciones,
                    l.updated_at::text AS updated_at
                FROM crm.lotes_inventario l
                LEFT JOIN auth.users ua ON ua.id = l.asesor_id
                LEFT JOIN crm.leads ld ON ld.id = l.lead_id
                WHERE {' AND '.join(where)}
                ORDER BY l.proyecto, l.manzana, l.lote
                LIMIT 1000
                """,
                params,
            )
            return {"items": [dict(r) for r in cur.fetchall()]}


@router.post("", status_code=201)
def create_lote(
    data: LoteCreateIn,
    user: TokenData = Depends(check_permission("lotes.manage")),
):
    est = data.estado.strip().lower()
    if est not in ("disponible", "separado", "vendido", "bloqueado"):
        raise HTTPException(status_code=400, detail="estado inválido")
    mon = data.moneda.strip().upper()
    if mon not in ("PEN", "USD"):
        raise HTTPException(status_code=400, detail="moneda debe ser PEN o USD")

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                INSERT INTO crm.lotes_inventario (
                    proyecto, manzana, lote, etapa, area_m2, moneda,
                    precio_lista, inicial_minima_pct, estado, lead_id, observaciones
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (proyecto, manzana, lote) DO UPDATE SET
                    etapa = EXCLUDED.etapa,
                    area_m2 = EXCLUDED.area_m2,
                    moneda = EXCLUDED.moneda,
                    precio_lista = EXCLUDED.precio_lista,
                    inicial_minima_pct = EXCLUDED.inicial_minima_pct,
                    estado = EXCLUDED.estado,
                    lead_id = EXCLUDED.lead_id,
                    observaciones = EXCLUDED.observaciones,
                    activo = TRUE,
                    updated_at = NOW()
                RETURNING id, proyecto, manzana, lote, estado, precio_lista::float AS precio_lista
                """,
                (
                    data.proyecto.strip(),
                    (data.manzana or "").strip(),
                    data.lote.strip(),
                    data.etapa.strip() if data.etapa else None,
                    data.area_m2,
                    mon,
                    data.precio_lista,
                    data.inicial_minima_pct,
                    est,
                    data.lead_id,
                    data.observaciones,
                ),
            )
            row = dict(cur.fetchone())
        conn.commit()
    return row


@router.patch("/{lote_id}")
def update_lote(
    lote_id: int,
    data: LoteUpdateIn,
    user: TokenData = Depends(check_permission("lotes.manage")),
):
    sent = data.model_dump(exclude_unset=True)
    if not sent:
        raise HTTPException(status_code=400, detail="Sin cambios")
    sets, params = [], []
    for k in ("proyecto", "manzana", "lote", "etapa", "area_m2", "moneda", "precio_lista", "inicial_minima_pct", "estado", "lead_id", "observaciones"):
        if k in sent:
            sets.append(f"{k} = %s")
            params.append(sent[k])
    sets.append("updated_at = NOW()")
    params.append(lote_id)

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"UPDATE crm.lotes_inventario SET {', '.join(sets)} WHERE id = %s AND activo = TRUE RETURNING id, proyecto, manzana, lote, estado",
                params,
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Lote no encontrado")
        conn.commit()
    return dict(row)


@router.post("/{lote_id}/liberar")
def liberar_lote_inventario(
    lote_id: int,
    user: TokenData = Depends(check_permission("lotes.manage")),
):
    """Libera un lote separado o resuelto en tiempo real, retornándolo a estado disponible."""
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                UPDATE crm.lotes_inventario
                SET estado = 'disponible',
                    lead_id = NULL,
                    asesor_id = NULL,
                    updated_at = NOW()
                WHERE id = %s AND activo = TRUE
                RETURNING id, proyecto, manzana, lote, estado
                """,
                (lote_id,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Lote no encontrado")
            cur.execute(
                """
                UPDATE crm.separaciones_registros
                SET estado = 'LIBERADO', updated_at = NOW()
                WHERE lote_id = %s AND activo = TRUE AND tipo = 'separacion' AND UPPER(COALESCE(estado,'')) = 'SEPARADO'
                """,
                (lote_id,),
            )
        conn.commit()
    return {"message": "Lote liberado y disponible en tiempo real", "lote": dict(row)}


@router.delete("/{lote_id}")
def delete_lote(lote_id: int, user: TokenData = Depends(check_permission("lotes.manage"))):
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute("UPDATE crm.lotes_inventario SET activo = FALSE WHERE id = %s RETURNING id", (lote_id,))
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail="Lote no encontrado")
        conn.commit()
    return {"message": "Lote eliminado del inventario"}


@router.post("/import-excel")
async def import_lotes_excel(
    file: UploadFile = File(...),
    user: TokenData = Depends(check_permission("lotes.manage")),
):
    import openpyxl

    raw = await file.read()
    wb = openpyxl.load_workbook(io.BytesIO(raw), data_only=True)
    ws = wb.active
    rows_iter = ws.iter_rows(values_only=True)
    try:
        headers = [str(c or "").strip().lower() for c in next(rows_iter)]
    except StopIteration:
        raise HTTPException(status_code=400, detail="Excel vacío")

    col_map = {h: idx for idx, h in enumerate(headers)}
    required = ("proyecto", "lote")
    if not all(k in col_map for k in required):
        raise HTTPException(status_code=400, detail="El Excel debe contener al menos columnas 'proyecto' y 'lote'")

    imported = 0
    with get_db() as conn:
        with conn.cursor() as cur:
            for r in rows_iter:
                proy = str(r[col_map["proyecto"]] or "").strip()
                lote = str(r[col_map["lote"]] or "").strip()
                if not proy or not lote:
                    continue
                mz = str(r[col_map["manzana"]] or "").strip() if "manzana" in col_map and r[col_map["manzana"]] is not None else ""
                area = float(r[col_map["area_m2"]]) if "area_m2" in col_map and r[col_map["area_m2"]] is not None else None
                precio = float(r[col_map["precio_lista"]]) if "precio_lista" in col_map and r[col_map["precio_lista"]] is not None else 0.0
                mon = str(r[col_map["moneda"]] or "PEN").strip().upper() if "moneda" in col_map else "PEN"
                if mon not in ("PEN", "USD"):
                    mon = "PEN"
                est = str(r[col_map["estado"]] or "disponible").strip().lower() if "estado" in col_map else "disponible"
                if est not in ("disponible", "separado", "vendido", "bloqueado"):
                    est = "disponible"
                cur.execute(
                    """
                    INSERT INTO crm.lotes_inventario (proyecto, manzana, lote, area_m2, moneda, precio_lista, estado)
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (proyecto, manzana, lote) DO UPDATE SET
                        area_m2 = COALESCE(EXCLUDED.area_m2, crm.lotes_inventario.area_m2),
                        moneda = EXCLUDED.moneda,
                        precio_lista = CASE WHEN EXCLUDED.precio_lista > 0 THEN EXCLUDED.precio_lista ELSE crm.lotes_inventario.precio_lista END,
                        estado = EXCLUDED.estado,
                        activo = TRUE,
                        updated_at = NOW()
                    """,
                    (proy, mz, lote, area, mon, precio, est),
                )
                imported += 1
        conn.commit()
    return {"message": f"Se importaron/actualizaron {imported} lotes", "imported": imported}


@router.post("/cotizar", status_code=201)
def crear_cotizacion(data: CotizacionIn, current_user: TokenData = Depends(get_current_user)):
    precio_final = round(max(0.0, data.precio_lista - data.descuento), 2)
    if data.cuota_inicial > precio_final:
        raise HTTPException(status_code=400, detail="La cuota inicial no puede superar el precio final")
    monto_financiar = round(precio_final - data.cuota_inicial, 2)
    cuota_mensual = _calc_cuota_mensual(monto_financiar, data.plazo_meses, data.tasa_interes_anual)
    codigo = f"COT-{date.today().strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
    vigencia_hasta = (date.today() + timedelta(days=data.vigencia_dias)).isoformat()

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            lote_id_final = data.lote_id
            lot_row = None
            if lote_id_final is not None:
                cur.execute(
                    "SELECT id, proyecto, manzana, lote, estado FROM crm.lotes_inventario WHERE id = %s AND activo = TRUE LIMIT 1",
                    (lote_id_final,),
                )
                lot_row = cur.fetchone()
            elif (data.proyecto or "").strip() and (data.lote or "").strip():
                proy_q = data.proyecto.strip()
                mz_q = (data.manzana or "").strip()
                lt_q = data.lote.strip()
                if mz_q:
                    cur.execute(
                        """
                        SELECT id, proyecto, manzana, lote, estado
                        FROM crm.lotes_inventario
                        WHERE activo = TRUE
                          AND LOWER(TRIM(proyecto)) = LOWER(TRIM(%s))
                          AND LOWER(TRIM(COALESCE(manzana, ''))) = LOWER(TRIM(%s))
                          AND LOWER(TRIM(lote)) = LOWER(TRIM(%s))
                        LIMIT 1
                        """,
                        (proy_q, mz_q, lt_q),
                    )
                else:
                    cur.execute(
                        """
                        SELECT id, proyecto, manzana, lote, estado
                        FROM crm.lotes_inventario
                        WHERE activo = TRUE
                          AND LOWER(TRIM(proyecto)) = LOWER(TRIM(%s))
                          AND LOWER(TRIM(lote)) = LOWER(TRIM(%s))
                        ORDER BY CASE WHEN COALESCE(TRIM(manzana), '') = '' THEN 0 ELSE 1 END, id ASC
                        LIMIT 1
                        """,
                        (proy_q, lt_q),
                    )
                lot_row = cur.fetchone()
                if lot_row:
                    lote_id_final = lot_row["id"]

            if lot_row and str(lot_row.get("estado") or "").lower() in ("vendido", "bloqueado"):
                raise HTTPException(
                    status_code=400,
                    detail=f"El lote {lot_row['proyecto']} Mz.{lot_row.get('manzana') or '—'} Lt.{lot_row['lote']} está {lot_row['estado']} y no puede cotizarse.",
                )

            cur.execute(
                """
                INSERT INTO crm.cotizaciones (
                    codigo, lead_id, lote_id, asesor_id, proyecto, manzana, lote,
                    area_m2, moneda, precio_lista, descuento, precio_final,
                    cuota_inicial, monto_financiar, plazo_meses, tasa_interes_anual,
                    cuota_mensual, observaciones, vigencia_hasta
                )
                VALUES (
                    %s, %s, %s, %s::uuid, %s, %s, %s,
                    %s, %s, %s, %s, %s,
                    %s, %s, %s, %s,
                    %s, %s, %s::date
                )
                RETURNING id, codigo, lote_id, proyecto, manzana, lote, moneda,
                          precio_lista::float AS precio_lista, descuento::float AS descuento,
                          precio_final::float AS precio_final, cuota_inicial::float AS cuota_inicial,
                          monto_financiar::float AS monto_financiar, plazo_meses,
                          tasa_interes_anual::float AS tasa_interes_anual,
                          cuota_mensual::float AS cuota_mensual,
                          vigencia_hasta::text AS vigencia_hasta, created_at::text AS created_at
                """,
                (
                    codigo, data.lead_id, lote_id_final, current_user.user_id,
                    data.proyecto.strip(), data.manzana or "", data.lote or "",
                    data.area_m2, data.moneda.strip().upper(), data.precio_lista, data.descuento,
                    precio_final, data.cuota_inicial, monto_financiar, data.plazo_meses,
                    data.tasa_interes_anual, cuota_mensual, data.observaciones, vigencia_hasta,
                ),
            )
            created = dict(cur.fetchone())
        conn.commit()
    return created


@router.get("/cotizaciones")
def list_cotizaciones(
    lead_id: Optional[int] = Query(None),
    current_user: TokenData = Depends(get_current_user),
):
    where = ["TRUE"]
    params: list = []
    if lead_id is not None:
        where.append("c.lead_id = %s")
        params.append(lead_id)
    if current_user.role == "asesor":
        where.append("c.asesor_id = %s::uuid")
        params.append(current_user.user_id)

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"""
                SELECT
                    c.id, c.codigo, c.lead_id, c.lote_id,
                    TRIM(COALESCE(ld.nombres,'') || ' ' || COALESCE(ld.apellidos,'')) AS cliente_nombre,
                    TRIM(COALESCE(ua.first_name,'') || ' ' || COALESCE(ua.last_name,'')) AS asesor_nombre,
                    c.proyecto, c.manzana, c.lote, c.area_m2::float AS area_m2,
                    c.moneda, c.precio_lista::float AS precio_lista,
                    c.descuento::float AS descuento, c.precio_final::float AS precio_final,
                    c.cuota_inicial::float AS cuota_inicial,
                    c.monto_financiar::float AS monto_financiar,
                    c.plazo_meses, c.tasa_interes_anual::float AS tasa_interes_anual,
                    c.cuota_mensual::float AS cuota_mensual,
                    c.vigencia_hasta::text AS vigencia_hasta,
                    c.observaciones, c.created_at::text AS created_at
                FROM crm.cotizaciones c
                LEFT JOIN crm.leads ld ON ld.id = c.lead_id
                LEFT JOIN auth.users ua ON ua.id = c.asesor_id
                WHERE {' AND '.join(where)}
                ORDER BY c.created_at DESC, c.id DESC
                LIMIT 200
                """,
                params,
            )
            return {"items": [dict(r) for r in cur.fetchall()]}


@router.get("/cotizaciones/{cot_id}/printable", response_class=HTMLResponse)
def printable_cotizacion(cot_id: int, current_user: TokenData = Depends(get_current_user)):
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT
                    c.*,
                    TRIM(COALESCE(ld.nombres,'') || ' ' || COALESCE(ld.apellidos,'')) AS cliente_nombre,
                    ld.dni AS cliente_dni, ld.telefono AS cliente_telefono,
                    TRIM(COALESCE(ua.first_name,'') || ' ' || COALESCE(ua.last_name,'')) AS asesor_nombre
                FROM crm.cotizaciones c
                LEFT JOIN crm.leads ld ON ld.id = c.lead_id
                LEFT JOIN auth.users ua ON ua.id = c.asesor_id
                WHERE c.id = %s
                """,
                (cot_id,),
            )
            c = cur.fetchone()
            if not c:
                raise HTTPException(status_code=404, detail="Cotización no encontrada")

    sim = "S/" if c["moneda"] == "PEN" else "US$"
    html = f"""<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><title>Cotización {c['codigo']}</title>
<style>
  body {{ font-family: Arial, sans-serif; color: #1e293b; margin: 32px; max-width: 780px; }}
  .hdr {{ display:flex; justify-content:space-between; border-bottom:3px solid #1F1D5C; padding-bottom:12px; margin-bottom:20px; }}
  h1 {{ margin:0; font-size:20px; color:#1F1D5C; }}
  table {{ width:100%; border-collapse:collapse; margin-top:16px; }}
  th, td {{ border:1px solid #cbd5e1; padding:8px 12px; text-align:left; font-size:13px; }}
  th {{ background:#f1f5f9; }}
  .total {{ font-size:16px; font-weight:700; color:#0f766e; }}
  @media print {{ .no-print {{ display:none; }} }}
</style></head>
<body>
  <div class="hdr">
    <div><h1>Palma del Río Inmobiliaria</h1><div>Proforma Comercial · {c['codigo']}</div></div>
    <div style="text-align:right;font-size:12px;">Emitida: {str(c['created_at'])[:10]}<br>Vigencia hasta: <b>{c['vigencia_hasta']}</b></div>
  </div>
  <p><b>Cliente:</b> {c.get('cliente_nombre') or 'Prospecto'} &nbsp;|&nbsp; <b>DNI:</b> {c.get('cliente_dni') or '—'} &nbsp;|&nbsp; <b>Asesor:</b> {c.get('asesor_nombre') or '—'}</p>
  <table>
    <tr><th>Proyecto</th><td>{c['proyecto']}</td><th>Manzana / Lote</th><td>Mz. {c.get('manzana') or '—'} / Lt. {c.get('lote') or '—'}</td></tr>
    <tr><th>Área (m²)</th><td>{c.get('area_m2') or '—'}</td><th>Moneda</th><td>{c['moneda']}</td></tr>
    <tr><th>Precio Lista</th><td>{sim} {float(c['precio_lista']):,.2f}</td><th>Descuento</th><td>{sim} {float(c['descuento']):,.2f}</td></tr>
    <tr><th>Precio Final</th><td class="total">{sim} {float(c['precio_final']):,.2f}</td><th>Cuota Inicial</th><td>{sim} {float(c['cuota_inicial']):,.2f}</td></tr>
    <tr><th>Saldo a Financiar</th><td>{sim} {float(c['monto_financiar']):,.2f}</td><th>Plazo / TEA</th><td>{c['plazo_meses']} meses · {float(c['tasa_interes_anual']):.2f}%</td></tr>
    <tr><th>Cuota Mensual Estimada</th><td colspan="3" class="total">{sim} {float(c['cuota_mensual']):,.2f} / mes</td></tr>
  </table>
  <p style="margin-top:16px;font-size:12px;color:#475569;">Observaciones: {c.get('observaciones') or 'Sujeto a disponibilidad de lote al momento de la separación.'}</p>
  <button class="no-print" onclick="window.print()" style="margin-top:16px;padding:8px 16px;background:#1F1D5C;color:#fff;border:none;border-radius:6px;cursor:pointer;">Imprimir / Guardar PDF</button>
</body></html>"""
    return HTMLResponse(content=html)
