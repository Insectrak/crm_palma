"""
movilidad.py — Control de Movilidad y Formato de Visitas a Proyecto (Formato de Lady).

Permite a los asesores registrar la solicitud de movilidad directamente al agendar una visita
a proyecto y a Operaciones / Supervisión / Gerencia gestionar unidades, choferes y estados.
"""
from __future__ import annotations

import io
import logging
from datetime import date, datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel, Field

from app.auth.jwt import get_current_user
from app.auth.permissions import can_view_all_data, has_permission
from app.auth.schemas import TokenData
from app.database import get_db

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/movilidad", tags=["Control de Movilidad"])


class MovilidadCreateIn(BaseModel):
    lead_id: Optional[int] = None
    contacto_id: Optional[int] = None
    proyecto: str = Field(..., min_length=1, max_length=150)
    fecha_visita: str
    punto_recojo: str = Field(..., min_length=2, max_length=250)
    referencia_recojo: Optional[str] = None
    num_acompanantes: int = Field(0, ge=0, le=20)
    cliente_nombre: str = Field(..., min_length=2, max_length=200)
    cliente_telefono: Optional[str] = None
    cliente_dni: Optional[str] = None
    requiere_movilidad: bool = True
    tipo_unidad: Optional[str] = "Automovil"
    observaciones: Optional[str] = None


class MovilidadUpdateIn(BaseModel):
    estado: Optional[str] = None
    tipo_unidad: Optional[str] = None
    chofer_asignado: Optional[str] = None
    placa: Optional[str] = None
    punto_recojo: Optional[str] = None
    referencia_recojo: Optional[str] = None
    fecha_visita: Optional[str] = None
    num_acompanantes: Optional[int] = None
    observaciones: Optional[str] = None


def _role_scope_clause(user: TokenData) -> tuple[str, list]:
    if user.role == "admin" or has_permission(user, "movilidad.manage") or can_view_all_data(user, "agenda"):
        return "TRUE", []
    if user.role == "supervisor":
        return (
            """(
                m.supervisor_id = %s::uuid
                OR m.asesor_id = %s::uuid
                OR m.asesor_id IN (
                    SELECT asesor_id FROM crm.equipos WHERE supervisor_id = %s::uuid AND activo = TRUE
                )
            )""",
            [user.user_id, user.user_id, user.user_id],
        )
    return "m.asesor_id = %s::uuid", [user.user_id]


@router.get("")
def list_movilidad(
    estado: Optional[str] = Query(None),
    proyecto: Optional[str] = Query(None),
    fecha_desde: Optional[str] = Query(None),
    fecha_hasta: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    current_user: TokenData = Depends(get_current_user),
):
    scope_sql, params = _role_scope_clause(current_user)
    where = [scope_sql]

    if estado and estado.strip():
        where.append("m.estado = %s")
        params.append(estado.strip().lower())
    if proyecto and proyecto.strip():
        where.append("LOWER(m.proyecto) = LOWER(%s)")
        params.append(proyecto.strip())
    if fecha_desde and fecha_desde.strip():
        where.append("(m.fecha_visita AT TIME ZONE 'America/Lima')::date >= %s::date")
        params.append(fecha_desde.strip())
    if fecha_hasta and fecha_hasta.strip():
        where.append("(m.fecha_visita AT TIME ZONE 'America/Lima')::date <= %s::date")
        params.append(fecha_hasta.strip())
    if search and search.strip():
        pat = f"%{search.strip()}%"
        where.append(
            "(m.cliente_nombre ILIKE %s OR COALESCE(m.cliente_telefono, '') ILIKE %s "
            "OR m.punto_recojo ILIKE %s OR COALESCE(m.chofer_asignado, '') ILIKE %s)"
        )
        params.extend([pat, pat, pat, pat])

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"""
                SELECT
                    m.id, m.lead_id, m.contacto_id,
                    m.asesor_id::text AS asesor_id,
                    TRIM(COALESCE(ua.first_name,'') || ' ' || COALESCE(ua.last_name,'')) AS asesor_nombre,
                    m.supervisor_id::text AS supervisor_id,
                    TRIM(COALESCE(us.first_name,'') || ' ' || COALESCE(us.last_name,'')) AS supervisor_nombre,
                    m.proyecto, m.fecha_visita::text AS fecha_visita,
                    m.punto_recojo, m.referencia_recojo, m.num_acompanantes,
                    m.cliente_nombre, m.cliente_telefono, m.cliente_dni,
                    m.requiere_movilidad, m.tipo_unidad, m.chofer_asignado, m.placa,
                    m.estado, m.observaciones, m.created_at::text AS created_at
                FROM crm.solicitudes_movilidad m
                LEFT JOIN auth.users ua ON ua.id = m.asesor_id
                LEFT JOIN auth.users us ON us.id = m.supervisor_id
                WHERE {' AND '.join(where)}
                ORDER BY m.fecha_visita DESC, m.id DESC
                LIMIT 500
                """,
                params,
            )
            items = [dict(r) for r in cur.fetchall()]

    resumen = {
        "total": len(items),
        "pendiente": sum(1 for i in items if i["estado"] == "pendiente"),
        "aprobada": sum(1 for i in items if i["estado"] == "aprobada"),
        "en_ruta": sum(1 for i in items if i["estado"] == "en_ruta"),
        "completada": sum(1 for i in items if i["estado"] == "completada"),
        "cancelada": sum(1 for i in items if i["estado"] == "cancelada"),
    }
    return {"resumen": resumen, "items": items}


@router.post("", status_code=201)
def create_movilidad(data: MovilidadCreateIn, current_user: TokenData = Depends(get_current_user)):
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            supervisor_id = None
            if data.lead_id:
                cur.execute(
                    "SELECT supervisor_id::text AS sup_id FROM crm.leads WHERE id = %s",
                    (data.lead_id,),
                )
                lrow = cur.fetchone()
                if lrow:
                    supervisor_id = lrow["sup_id"]
            if not supervisor_id:
                cur.execute(
                    "SELECT supervisor_id::text AS sup_id FROM crm.equipos WHERE asesor_id = %s::uuid AND activo = TRUE LIMIT 1",
                    (current_user.user_id,),
                )
                erow = cur.fetchone()
                if erow:
                    supervisor_id = erow["sup_id"]

            cur.execute(
                """
                INSERT INTO crm.solicitudes_movilidad (
                    lead_id, contacto_id, asesor_id, supervisor_id,
                    proyecto, fecha_visita, punto_recojo, referencia_recojo,
                    num_acompanantes, cliente_nombre, cliente_telefono, cliente_dni,
                    requiere_movilidad, tipo_unidad, observaciones
                )
                VALUES (
                    %s, %s, %s::uuid,
                    CASE WHEN %s IS NULL THEN NULL ELSE %s::uuid END,
                    %s, %s::timestamptz, %s, %s,
                    %s, %s, %s, %s,
                    %s, %s, %s
                )
                RETURNING id, estado, fecha_visita::text AS fecha_visita
                """,
                (
                    data.lead_id, data.contacto_id, current_user.user_id,
                    supervisor_id, supervisor_id,
                    data.proyecto.strip(), data.fecha_visita, data.punto_recojo.strip(),
                    data.referencia_recojo.strip() if data.referencia_recojo else None,
                    data.num_acompanantes, data.cliente_nombre.strip(),
                    data.cliente_telefono, data.cliente_dni,
                    data.requiere_movilidad, data.tipo_unidad,
                    data.observaciones,
                ),
            )
            created = dict(cur.fetchone())
        conn.commit()

    return {"message": "Solicitud de movilidad registrada", **created}


@router.patch("/{movilidad_id}")
def update_movilidad(
    movilidad_id: int,
    data: MovilidadUpdateIn,
    current_user: TokenData = Depends(get_current_user),
):
    sent = data.model_dump(exclude_unset=True)
    if not sent:
        raise HTTPException(status_code=400, detail="Sin cambios")

    is_manager = (
        current_user.role in ("admin", "supervisor")
        or has_permission(current_user, "movilidad.manage")
    )
    if ("estado" in sent or "chofer_asignado" in sent or "placa" in sent) and not is_manager:
        # Asesor solo puede cancelar su propia solicitud pendiente
        if not (sent.get("estado") == "cancelada" and len(sent) == 1):
            raise HTTPException(
                status_code=403,
                detail="Solo Administración, Supervisión o Control de Movilidad puede aprobar o asignar unidad.",
            )

    valid_estados = {"pendiente", "aprobada", "en_ruta", "completada", "cancelada"}
    if "estado" in sent and sent["estado"] not in valid_estados:
        raise HTTPException(status_code=400, detail=f"Estado inválido. Permitidos: {', '.join(sorted(valid_estados))}")

    sets, params = [], []
    for k in ("estado", "tipo_unidad", "chofer_asignado", "placa", "punto_recojo", "referencia_recojo", "num_acompanantes", "observaciones"):
        if k in sent:
            sets.append(f"{k} = %s")
            params.append(sent[k])
    if "fecha_visita" in sent and sent["fecha_visita"]:
        sets.append("fecha_visita = %s::timestamptz")
        params.append(sent["fecha_visita"])
    if sent.get("estado") == "aprobada":
        sets.append("aprobado_por = %s::uuid")
        params.append(current_user.user_id)
    sets.append("updated_at = NOW()")
    params.append(movilidad_id)

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            if not is_manager:
                cur.execute(
                    "SELECT id FROM crm.solicitudes_movilidad WHERE id = %s AND asesor_id = %s::uuid",
                    (movilidad_id, current_user.user_id),
                )
                if not cur.fetchone():
                    raise HTTPException(status_code=404, detail="Solicitud no encontrada o sin permiso")
            cur.execute(
                f"UPDATE crm.solicitudes_movilidad SET {', '.join(sets)} WHERE id = %s RETURNING id, estado",
                params,
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Solicitud de movilidad no encontrada")
        conn.commit()
    return dict(row)


@router.get("/export")
def export_movilidad_excel(
    estado: Optional[str] = Query(None),
    fecha_desde: Optional[str] = Query(None),
    fecha_hasta: Optional[str] = Query(None),
    current_user: TokenData = Depends(get_current_user),
):
    if current_user.role == "asesor" and not getattr(current_user, "permissions", {}).get("_all"):
        raise HTTPException(status_code=403, detail="Los asesores no tienen permitido exportar reportes.")

    import openpyxl
    from openpyxl.styles import Font, PatternFill

    res = list_movilidad(estado=estado, fecha_desde=fecha_desde, fecha_hasta=fecha_hasta, current_user=current_user)
    items = res["items"]

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Control de Movilidad"

    headers = [
        "ID", "Fecha Visita", "Proyecto", "Cliente", "Teléfono", "DNI",
        "Asesor", "Supervisor", "Punto Recojo", "Referencia",
        "Acompañantes", "Unidad", "Chofer", "Placa", "Estado", "Observaciones",
    ]
    fill = PatternFill(start_color="1F1D5C", end_color="1F1D5C", fill_type="solid")
    font = Font(bold=True, color="FFFFFF")
    for c_idx, h in enumerate(headers, start=1):
        cell = ws.cell(row=1, column=c_idx, value=h)
        cell.fill = fill
        cell.font = font

    for r_idx, it in enumerate(items, start=2):
        vals = [
            it["id"], it["fecha_visita"], it["proyecto"], it["cliente_nombre"],
            it["cliente_telefono"] or "", it["cliente_dni"] or "",
            it["asesor_nombre"] or "", it["supervisor_nombre"] or "",
            it["punto_recojo"], it["referencia_recojo"] or "",
            it["num_acompanantes"], it["tipo_unidad"] or "",
            it["chofer_asignado"] or "", it["placa"] or "",
            (it["estado"] or "").upper(), it["observaciones"] or "",
        ]
        for c_idx, v in enumerate(vals, start=1):
            ws.cell(row=r_idx, column=c_idx, value=v)

    out = io.BytesIO()
    wb.save(out)
    out.seek(0)
    return StreamingResponse(
        out,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="control_movilidad_{date.today().isoformat()}.xlsx"'},
    )
