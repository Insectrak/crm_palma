"""
movilidad.py — Control de Movilidad y Formato de Visitas a Proyecto.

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
    quienes_van: Optional[str] = None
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
        est_f = estado.strip().lower()
        if est_f == "pendiente":
            where.append("m.estado IN ('pendiente', 'pendiente_supervisor')")
        else:
            where.append("m.estado = %s")
            params.append(est_f)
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
                    m.quienes_van,
                    m.cliente_nombre, m.cliente_telefono, m.cliente_dni,
                    m.requiere_movilidad, m.tipo_unidad, m.chofer_asignado, m.placa,
                    m.estado, m.observaciones, m.motivo_rechazo,
                    m.aprobado_supervisor_at::text AS aprobado_supervisor_at,
                    m.aprobado_movilidad_at::text AS aprobado_movilidad_at,
                    TRIM(COALESCE(usup.first_name,'') || ' ' || COALESCE(usup.last_name,'')) AS aprobado_supervisor_nombre,
                    TRIM(COALESCE(umov.first_name,'') || ' ' || COALESCE(umov.last_name,'')) AS aprobado_movilidad_nombre,
                    m.created_at::text AS created_at
                FROM crm.solicitudes_movilidad m
                LEFT JOIN auth.users ua ON ua.id = m.asesor_id
                LEFT JOIN auth.users us ON us.id = m.supervisor_id
                LEFT JOIN auth.users usup ON usup.id = m.aprobado_supervisor_por
                LEFT JOIN auth.users umov ON umov.id = m.aprobado_movilidad_por
                WHERE {' AND '.join(where)}
                ORDER BY m.fecha_visita DESC, m.id DESC
                LIMIT 500
                """,
                params,
            )
            items = [dict(r) for r in cur.fetchall()]

    resumen = {
        "total": len(items),
        "pendiente": sum(1 for i in items if i["estado"] in ("pendiente", "pendiente_supervisor")),
        "pendiente_supervisor": sum(1 for i in items if i["estado"] in ("pendiente", "pendiente_supervisor")),
        "aprobada_supervisor": sum(1 for i in items if i["estado"] == "aprobada_supervisor"),
        "aprobada": sum(1 for i in items if i["estado"] == "aprobada"),
        "en_ruta": sum(1 for i in items if i["estado"] == "en_ruta"),
        "completada": sum(1 for i in items if i["estado"] == "completada"),
        "cancelada": sum(1 for i in items if i["estado"] in ("cancelada", "rechazada")),
    }
    return {"resumen": resumen, "items": items}


@router.get("/mis-pendientes")
def mis_movilidades_pendientes(current_user: TokenData = Depends(get_current_user)):
    """Devuelve solicitudes de movilidad activas/pendientes para aviso en panel de asesor o supervisor."""
    scope_sql, params = _role_scope_clause(current_user)
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"""
                SELECT
                    m.id, m.lead_id, m.proyecto, m.fecha_visita::text AS fecha_visita,
                    m.punto_recojo, m.quienes_van, m.cliente_nombre, m.estado,
                    m.chofer_asignado, m.placa,
                    TRIM(COALESCE(us.first_name,'') || ' ' || COALESCE(us.last_name,'')) AS supervisor_nombre
                FROM crm.solicitudes_movilidad m
                LEFT JOIN auth.users us ON us.id = m.supervisor_id
                WHERE {scope_sql}
                  AND m.estado IN ('pendiente', 'pendiente_supervisor', 'aprobada_supervisor')
                ORDER BY m.fecha_visita ASC, m.id DESC
                LIMIT 30
                """,
                params,
            )
            pendientes = [dict(r) for r in (cur.fetchall() or [])]

    pend_sup = [p for p in pendientes if p["estado"] in ("pendiente", "pendiente_supervisor")]
    pend_mov = [p for p in pendientes if p["estado"] == "aprobada_supervisor"]
    return {
        "total_pendientes": len(pendientes),
        "pendiente_supervisor_count": len(pend_sup),
        "aprobada_supervisor_count": len(pend_mov),
        "items": pendientes,
    }


def _is_jefatura_or_movilidad_approver(user: TokenData) -> bool:
    if user.role == "admin" or has_permission(user, "_all") or has_permission(user, "movilidad.manage"):
        return True
    role_name = str(getattr(user, "role", "") or "").lower()
    if role_name in ("administracion", "movilidad", "operaciones", "jefatura"):
        return True
    if getattr(user, "role_id", None):
        try:
            with get_db() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT LOWER(COALESCE(name, '')) FROM auth.roles WHERE id = %s LIMIT 1",
                        (user.role_id,),
                    )
                    r = cur.fetchone()
                    if r and r[0] in ("administracion", "movilidad", "operaciones", "jefatura"):
                        return True
        except Exception:
            pass
    return False


def _is_supervisor_approver(user: TokenData) -> bool:
    return user.role in ("supervisor", "admin") or has_permission(user, "_all") or has_permission(user, "movilidad.manage")


def _notify_movilidad_users(user_ids: list[str], title_msg: str, req_id: int, lead_id: Optional[int], notif_type: str):
    if not user_ids:
        return
    try:
        from app.services import notification_service
        for uid in dict.fromkeys(str(u) for u in user_ids if u):
            notification_service.notify(
                event_type="lead_created",
                recipient_user_id=uid,
                context={"lead_name": title_msg, "lead_id": lead_id or req_id},
                data={"type": notif_type, "movilidad_id": str(req_id), "lead_id": str(lead_id or "")},
            )
    except Exception as exc:  # noqa: BLE001
        logger.warning("[Movilidad] Error enviando push (%s): %s", notif_type, exc)


@router.post("", status_code=201)
def create_movilidad(data: MovilidadCreateIn, current_user: TokenData = Depends(get_current_user)):
    from app.utils.date_range import normalize_lima_timestamp
    fecha_visita_norm = normalize_lima_timestamp(data.fecha_visita) or data.fecha_visita
    notify_targets: list[str] = []
    asesor_nombre = getattr(current_user, "nombre_completo", None) or current_user.email or "Asesor"
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            if data.lead_id:
                cur.execute(
                    """
                    SELECT id, estado, fecha_visita::text AS fecha_visita, contacto_id
                    FROM crm.solicitudes_movilidad
                    WHERE lead_id = %s
                      AND estado IN ('pendiente', 'pendiente_supervisor', 'aprobada_supervisor', 'aprobada', 'en_ruta')
                      AND (fecha_visita AT TIME ZONE 'America/Lima')::date = (%s::timestamptz AT TIME ZONE 'America/Lima')::date
                    ORDER BY id DESC
                    LIMIT 1
                    """,
                    (data.lead_id, fecha_visita_norm),
                )
                existing_mov = cur.fetchone()
                if existing_mov:
                    if data.contacto_id and not existing_mov.get("contacto_id"):
                        cur.execute(
                            "UPDATE crm.solicitudes_movilidad SET contacto_id = %s, updated_at = NOW() WHERE id = %s",
                            (data.contacto_id, existing_mov["id"]),
                        )
                        conn.commit()
                    return {
                        "message": "Ya existe una solicitud de movilidad activa para este lead en esa fecha",
                        "id": existing_mov["id"],
                        "estado": existing_mov["estado"],
                        "fecha_visita": existing_mov["fecha_visita"],
                        "deduplicated": True,
                    }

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
                "SELECT TRIM(COALESCE(first_name,'') || ' ' || COALESCE(last_name,'')) AS n FROM auth.users WHERE id = %s::uuid",
                (current_user.user_id,),
            )
            arow = cur.fetchone()
            if arow and (arow.get("n") or "").strip():
                asesor_nombre = arow["n"].strip()

            cur.execute(
                """
                INSERT INTO crm.solicitudes_movilidad (
                    lead_id, contacto_id, asesor_id, supervisor_id,
                    proyecto, fecha_visita, punto_recojo, referencia_recojo,
                    num_acompanantes, quienes_van, cliente_nombre, cliente_telefono, cliente_dni,
                    requiere_movilidad, tipo_unidad, estado, observaciones
                )
                VALUES (
                    %s, %s, %s::uuid,
                    CASE WHEN %s IS NULL THEN NULL ELSE %s::uuid END,
                    %s, %s::timestamptz, %s, %s,
                    %s, %s, %s, %s, %s,
                    %s, %s, 'pendiente_supervisor', %s
                )
                RETURNING id, estado, fecha_visita::text AS fecha_visita
                """,
                (
                    data.lead_id, data.contacto_id, current_user.user_id,
                    supervisor_id, supervisor_id,
                    data.proyecto.strip(), fecha_visita_norm, data.punto_recojo.strip(),
                    data.referencia_recojo.strip() if data.referencia_recojo else None,
                    data.num_acompanantes,
                    data.quienes_van.strip() if data.quienes_van else None,
                    data.cliente_nombre.strip(),
                    data.cliente_telefono, data.cliente_dni,
                    data.requiere_movilidad, data.tipo_unidad,
                    data.observaciones,
                ),
            )
            created = dict(cur.fetchone())

            if supervisor_id:
                notify_targets.append(supervisor_id)
            else:
                cur.execute("SELECT id::text AS id FROM auth.users WHERE role = 'admin' AND is_active = TRUE LIMIT 5")
                notify_targets.extend(r["id"] for r in (cur.fetchall() or []))
        conn.commit()

    _notify_movilidad_users(
        notify_targets,
        f"🚗 Movilidad #{created['id']} pendiente de tu aprobación: {asesor_nombre} · {data.proyecto.strip()} ({data.cliente_nombre.strip()})",
        created["id"],
        data.lead_id,
        "movilidad_pendiente_supervisor",
    )

    return {"message": "Solicitud de movilidad enviada a Supervisor para aprobación", **created}


class MovilidadAprobarSupIn(BaseModel):
    observaciones: Optional[str] = None


@router.post("/{movilidad_id}/aprobar-supervisor")
def aprobar_movilidad_supervisor(
    movilidad_id: int,
    data: Optional[MovilidadAprobarSupIn] = None,
    current_user: TokenData = Depends(get_current_user),
):
    """Nivel 1: Supervisor aprueba el viaje y lo pasa a Jefatura (Movilidad)."""
    if not _is_supervisor_approver(current_user):
        raise HTTPException(status_code=403, detail="Solo Supervisión o Gerencia puede realizar la aprobación inicial.")

    jefatura_targets: list[str] = []
    jefatura_emails: list[str] = []
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT m.id, m.lead_id, m.estado, m.proyecto, m.fecha_visita::text AS fecha_visita,
                       m.cliente_nombre, m.asesor_id::text AS asesor_id,
                       TRIM(COALESCE(ua.first_name,'') || ' ' || COALESCE(ua.last_name,'')) AS asesor_nombre
                FROM crm.solicitudes_movilidad m
                LEFT JOIN auth.users ua ON ua.id = m.asesor_id
                WHERE m.id = %s
                """,
                (movilidad_id,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Solicitud de movilidad no encontrada")
            if row["estado"] not in ("pendiente", "pendiente_supervisor"):
                raise HTTPException(status_code=400, detail=f"La solicitud está en estado '{row['estado']}' y no espera aprobación inicial.")

            extra_obs = data.observaciones.strip() if (data and data.observaciones and data.observaciones.strip()) else None
            cur.execute(
                """
                UPDATE crm.solicitudes_movilidad
                SET estado = 'aprobada_supervisor',
                    aprobado_supervisor_por = %s::uuid,
                    aprobado_supervisor_at = NOW(),
                    observaciones = CASE WHEN %s IS NOT NULL THEN COALESCE(observaciones || E'\n', '') || 'Sup: ' || %s ELSE observaciones END,
                    updated_at = NOW()
                WHERE id = %s
                RETURNING id, estado
                """,
                (current_user.user_id, extra_obs, extra_obs, movilidad_id),
            )
            updated = dict(cur.fetchone())

            # Buscar a Jefatura / Movilidad / Administración para el Nivel 2
            cur.execute(
                """
                SELECT u.id::text AS id, u.email
                FROM auth.users u
                LEFT JOIN auth.roles r ON r.id = u.role_id
                WHERE u.is_active = TRUE
                  AND (
                      LOWER(COALESCE(r.name, '')) IN ('administracion', 'movilidad', 'operaciones', 'jefatura')
                      OR COALESCE(r.permissions->>'movilidad.manage', '') = 'true'
                      OR u.role = 'admin'
                  )
                LIMIT 15
                """
            )
            for u in (cur.fetchall() or []):
                jefatura_targets.append(u["id"])
                if u.get("email"):
                    jefatura_emails.append(u["email"])
        conn.commit()

    _notify_movilidad_users(
        jefatura_targets,
        f"🚐 Movilidad #{movilidad_id} aprobada por Supervisor: {row.get('asesor_nombre') or 'Asesor'} → {row['proyecto']} (asignar chofer y placa)",
        movilidad_id,
        row.get("lead_id"),
        "movilidad_pendiente_jefatura",
    )
    if row.get("asesor_id"):
        _notify_movilidad_users(
            [row["asesor_id"]],
            f"👍 Tu solicitud #{movilidad_id} ({row['proyecto']}) fue aprobada por Supervisor y pasó a Jefatura para asignar unidad.",
            movilidad_id,
            row.get("lead_id"),
            "movilidad_aprobada_supervisor",
        )

    return {"message": "Aprobación inicial registrada. Notificado a Jefatura / Movilidad.", **updated}


class MovilidadAprobarFinalIn(BaseModel):
    chofer_asignado: Optional[str] = None
    placa: Optional[str] = None
    tipo_unidad: Optional[str] = "Automovil"
    observaciones: Optional[str] = None


@router.post("/{movilidad_id}/aprobar-movilidad")
def aprobar_movilidad_final(
    movilidad_id: int,
    data: MovilidadAprobarFinalIn,
    current_user: TokenData = Depends(get_current_user),
):
    """Nivel 2 (Jefatura / Movilidad): asigna chofer y placa, confirma al asesor y registra la visita oficial."""
    if not _is_jefatura_or_movilidad_approver(current_user):
        raise HTTPException(status_code=403, detail="Solo Jefatura, Administración o Control de Movilidad puede asignar chofer/placa y aprobar.")

    tipo_u = (data.tipo_unidad or "Automovil").strip()
    chofer = (data.chofer_asignado or "").strip()
    placa = (data.placa or "").strip().upper()
    if tipo_u.lower() != "movilidad propia" and (not chofer or not placa):
        raise HTTPException(status_code=400, detail="Debes ingresar el chofer asignado y la placa del vehículo para aprobar.")

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT id, lead_id, contacto_id, asesor_id::text AS asesor_id,
                       proyecto, fecha_visita, punto_recojo, quienes_van, cliente_nombre, estado
                FROM crm.solicitudes_movilidad
                WHERE id = %s
                """,
                (movilidad_id,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Solicitud de movilidad no encontrada")
            if row["estado"] in ("cancelada", "rechazada", "completada"):
                raise HTTPException(status_code=400, detail=f"La solicitud en estado '{row['estado']}' no puede aprobarse.")

            obs_extra = data.observaciones.strip() if (data.observaciones and data.observaciones.strip()) else None
            cur.execute(
                """
                UPDATE crm.solicitudes_movilidad
                SET estado = 'aprobada',
                    tipo_unidad = %s,
                    chofer_asignado = %s,
                    placa = %s,
                    aprobado_por = %s::uuid,
                    aprobado_movilidad_por = %s::uuid,
                    aprobado_movilidad_at = NOW(),
                    observaciones = CASE WHEN %s IS NOT NULL THEN COALESCE(observaciones || E'\n', '') || 'Movilidad: ' || %s ELSE observaciones END,
                    updated_at = NOW()
                WHERE id = %s
                RETURNING id, estado, chofer_asignado, placa, tipo_unidad
                """,
                (tipo_u, chofer or "Movilidad propia", placa or "PROPIA", current_user.user_id, current_user.user_id, obs_extra, obs_extra, movilidad_id),
            )
            updated = dict(cur.fetchone())

            # Registrar oficialmente la Visita al proyecto en la lista de citas/contactos si aún no tiene contacto vinculado
            detalle_mov = f"Visita al proyecto {row['proyecto']} aprobada · Unidad: {tipo_u}"
            if chofer:
                detalle_mov += f" · Chofer: {chofer}"
            if placa:
                detalle_mov += f" · Placa: {placa}"
            if row.get("quienes_van"):
                detalle_mov += f" · Asisten: {row['quienes_van']}"

            cur.execute("SELECT id FROM crm.cita_estados WHERE codigo = 'pendiente' LIMIT 1")
            pe_row = cur.fetchone()
            pendiente_cita_id = pe_row["id"] if pe_row else None

            contacto_id_final = row.get("contacto_id")
            if contacto_id_final:
                cur.execute(
                    """
                    UPDATE crm.contactos
                    SET tipo_contacto = 'cita',
                        tipo_cita = 'Visita al proyecto',
                        resultado = COALESCE(NULLIF(resultado, ''), 'cita_agendada'),
                        cita_estado_id = COALESCE(cita_estado_id, %s),
                        notas = CASE WHEN COALESCE(TRIM(notas), '') = '' THEN %s ELSE notas || E'\n' || %s END
                    WHERE id = %s
                    """,
                    (pendiente_cita_id, detalle_mov, detalle_mov, contacto_id_final),
                )
            elif row.get("lead_id"):
                # Evitar duplicar una cita de Visita al proyecto si ya existe una en la misma fecha Lima
                cur.execute(
                    """
                    SELECT c.id
                    FROM crm.contactos c
                    LEFT JOIN crm.cita_estados ce ON ce.id = c.cita_estado_id
                    WHERE c.lead_id = %s
                      AND (c.tipo_contacto = 'cita' OR c.fecha_cita IS NOT NULL)
                      AND LOWER(COALESCE(c.tipo_cita, '')) LIKE '%%visita%%'
                      AND COALESCE(LOWER(ce.codigo), '') <> 'cancelada'
                      AND (
                          c.fecha_cita IS NULL
                          OR (c.fecha_cita AT TIME ZONE 'America/Lima')::date = (%s::timestamptz AT TIME ZONE 'America/Lima')::date
                      )
                    ORDER BY c.id DESC
                    LIMIT 1
                    """,
                    (row["lead_id"], row["fecha_visita"]),
                )
                existing_cita = cur.fetchone()
                if existing_cita:
                    contacto_id_final = existing_cita["id"]
                    cur.execute(
                        """
                        UPDATE crm.contactos
                        SET notas = CASE
                            WHEN COALESCE(TRIM(notas), '') = '' THEN %s
                            WHEN POSITION('aprobada' IN LOWER(notas)) > 0 THEN notas
                            ELSE notas || E'\n' || %s
                        END
                        WHERE id = %s
                        """,
                        (detalle_mov, detalle_mov, contacto_id_final),
                    )
                    cur.execute(
                        "UPDATE crm.solicitudes_movilidad SET contacto_id = %s WHERE id = %s",
                        (contacto_id_final, movilidad_id),
                    )
                else:
                    cur.execute(
                        """
                        INSERT INTO crm.contactos (
                            lead_id, asesor_id, tipo_contacto, resultado, notas,
                            fecha_cita, tipo_cita, cita_estado_id
                        )
                        VALUES (%s, %s::uuid, 'cita', 'cita_agendada', %s, %s, 'Visita al proyecto', %s)
                        RETURNING id
                        """,
                        (row["lead_id"], row.get("asesor_id") or current_user.user_id, detalle_mov, row["fecha_visita"], pendiente_cita_id),
                    )
                    c_created = cur.fetchone()
                    if c_created:
                        contacto_id_final = c_created["id"]
                        cur.execute(
                            "UPDATE crm.solicitudes_movilidad SET contacto_id = %s WHERE id = %s",
                            (contacto_id_final, movilidad_id),
                        )
            updated["contacto_id"] = contacto_id_final
        conn.commit()

    if row.get("asesor_id"):
        _notify_movilidad_users(
            [row["asesor_id"]],
            f"✅ Movilidad aprobada ({row['proyecto']}): Chofer {chofer or 'Propio'} · Placa {placa or 'N/A'}. Visita oficial registrada.",
            movilidad_id,
            row.get("lead_id"),
            "movilidad_confirmada_asesor",
        )

    return {"message": "Movilidad aprobada, chofer/placa asignados y visita oficial registrada.", **updated}


class MovilidadRechazoIn(BaseModel):
    motivo: Optional[str] = None


@router.post("/{movilidad_id}/rechazar")
def rechazar_movilidad(
    movilidad_id: int,
    data: Optional[MovilidadRechazoIn] = None,
    current_user: TokenData = Depends(get_current_user),
):
    if not (_is_supervisor_approver(current_user) or _is_jefatura_or_movilidad_approver(current_user)):
        raise HTTPException(status_code=403, detail="Sin permiso para rechazar solicitudes de movilidad.")
    motivo = (data.motivo if data and data.motivo else "Solicitud observada / rechazada").strip()
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                UPDATE crm.solicitudes_movilidad
                SET estado = 'rechazada',
                    rechazado_por = %s::uuid,
                    motivo_rechazo = %s,
                    updated_at = NOW()
                WHERE id = %s
                RETURNING id, lead_id, proyecto, asesor_id::text AS asesor_id, estado
                """,
                (current_user.user_id, motivo, movilidad_id),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Solicitud no encontrada")
        conn.commit()
    if row.get("asesor_id"):
        _notify_movilidad_users(
            [row["asesor_id"]],
            f"❌ Solicitud de movilidad #{movilidad_id} ({row['proyecto']}) rechazada: {motivo}",
            movilidad_id,
            row.get("lead_id"),
            "movilidad_rechazada",
        )
    return dict(row)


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

    valid_estados = {"pendiente", "pendiente_supervisor", "aprobada_supervisor", "aprobada", "en_ruta", "completada", "cancelada", "rechazada"}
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
    proyecto: Optional[str] = Query(None),
    fecha_desde: Optional[str] = Query(None),
    fecha_hasta: Optional[str] = Query(None),
    current_user: TokenData = Depends(get_current_user),
):
    if current_user.role == "asesor" and not getattr(current_user, "permissions", {}).get("_all"):
        raise HTTPException(status_code=403, detail="Los asesores no tienen permitido exportar reportes.")

    import openpyxl
    from openpyxl.styles import Font, PatternFill

    res = list_movilidad(estado=estado, proyecto=proyecto, fecha_desde=fecha_desde, fecha_hasta=fecha_hasta, current_user=current_user)
    items = res["items"]

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Control de Movilidad"

    headers = [
        "ID", "Fecha Visita", "Proyecto", "Cliente", "Teléfono", "DNI",
        "Asesor", "Supervisor", "Punto Recojo", "Referencia",
        "Acompañantes", "Quiénes van", "Unidad", "Chofer", "Placa", "Estado", "Observaciones",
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
            it["num_acompanantes"], it.get("quienes_van") or "", it["tipo_unidad"] or "",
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
