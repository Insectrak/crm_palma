"""
read_api.py — API Keys de Solo Lectura (X-Api-Key: ro_<prefix>_<secret>).

Permite a terceros o sistemas BI autorizados consultar leads, exportar leads
a Excel (.xlsx) y leer el historial de cambios de estado SIN poder crear,
modificar ni eliminar registros del CRM.

Routers expuestos:
  - /api/admin/read-api-keys/* : gestión admin de llaves (JWT + integraciones.manage)
  - /api/read/*                : endpoints públicos de SOLO LECTURA (X-Api-Key: ro_...)
"""
from __future__ import annotations

import hashlib
import hmac
import io
import ipaddress
import json
import logging
import secrets
import time
from collections import deque
from datetime import date, datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel, Field

from app.auth.permissions import check_permission
from app.auth.schemas import TokenData
from app.database import get_db

logger = logging.getLogger(__name__)

admin_router = APIRouter(prefix="/api/admin/read-api-keys", tags=["Admin / Read-Only API Keys"])
read_router = APIRouter(prefix="/api/read", tags=["API Pública Solo Lectura"])

KEY_PREFIX = "ro_"
PREFIX_LEN = 8
SECRET_LEN = 32
ALLOWED_SCOPES = {"leads:read", "leads:export", "leads:history"}

# Sliding window in-memory rate limit por key_id
_RATE_WINDOWS: dict[str, deque[float]] = {}


def _generate_key() -> tuple[str, str, str]:
    prefix_rand = secrets.token_urlsafe(PREFIX_LEN)[:PREFIX_LEN]
    secret_rand = secrets.token_urlsafe(SECRET_LEN * 2)[:SECRET_LEN]
    full_key = f"{KEY_PREFIX}{prefix_rand}_{secret_rand}"
    public_prefix = f"{KEY_PREFIX}{prefix_rand}"
    key_hash = hashlib.sha256(full_key.encode("utf-8")).hexdigest()
    return full_key, public_prefix, key_hash


def _parse_prefix(key: str) -> Optional[str]:
    if not key or not key.startswith(KEY_PREFIX):
        return None
    parts = key.split("_")
    if len(parts) < 3 or not parts[1]:
        return None
    return f"{KEY_PREFIX}{parts[1]}"


def _get_client_ip(request: Request) -> Optional[str]:
    fwd = request.headers.get("X-Forwarded-For", "")
    if fwd:
        return fwd.split(",")[0].strip()
    cf = request.headers.get("CF-Connecting-IP")
    if cf:
        return cf.strip()
    return request.client.host if request.client else None


def _ip_allowed(client_ip: str, whitelist: list[str]) -> bool:
    try:
        ip_obj = ipaddress.ip_address(client_ip)
    except ValueError:
        return False
    for entry in whitelist:
        try:
            net = ipaddress.ip_network(entry.strip(), strict=False)
            if ip_obj in net:
                return True
        except ValueError:
            continue
    return False


def _check_rate_limit(key_id: str, limit_per_min: int) -> bool:
    now = time.monotonic()
    q = _RATE_WINDOWS.setdefault(key_id, deque())
    cutoff = now - 60.0
    while q and q[0] < cutoff:
        q.popleft()
    if len(q) >= limit_per_min:
        return False
    q.append(now)
    return True


def _log_access(
    *,
    key_id: Optional[str],
    prefix: Optional[str],
    ip: Optional[str],
    path: str,
    query_params: Optional[dict],
    status_code: int,
    error_msg: Optional[str] = None,
) -> None:
    try:
        with get_db() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO crm.read_api_key_logs (
                        key_id, api_key_prefix, ip, method, path, query_params, status_code, error_msg
                    )
                    VALUES (
                        CASE WHEN %s IS NULL THEN NULL ELSE %s::uuid END,
                        %s, %s, 'GET', %s, %s::jsonb, %s, %s
                    )
                    """,
                    (
                        key_id, key_id, prefix, ip, path,
                        json.dumps(query_params or {}, default=str),
                        status_code, error_msg,
                    ),
                )
                if key_id and 200 <= status_code < 400:
                    cur.execute(
                        """
                        UPDATE crm.read_api_keys
                        SET last_used_at = NOW(), request_count = request_count + 1
                        WHERE id = %s::uuid
                        """,
                        (key_id,),
                    )
            conn.commit()
    except Exception as exc:  # noqa: BLE001
        logger.debug("[read_api] error guardando log de acceso: %s", exc)


def require_read_api_key(required_scope: str):
    """Dependency factory que autentica `X-Api-Key: ro_...`, valida scope y rate limit."""
    def _dep(
        request: Request,
        x_api_key: Optional[str] = Header(None, alias="X-Api-Key"),
    ) -> dict:
        ip = _get_client_ip(request)
        qparams = dict(request.query_params)
        path = str(request.url.path)

        if not x_api_key:
            raise HTTPException(401, "Header X-Api-Key ausente.")

        prefix = _parse_prefix(x_api_key.strip())
        if not prefix:
            _log_access(key_id=None, prefix=x_api_key[:12], ip=ip, path=path, query_params=qparams, status_code=401, error_msg="formato invalido")
            raise HTTPException(401, "API key de lectura con formato inválido (esperado ro_...).")

        incoming_hash = hashlib.sha256(x_api_key.strip().encode("utf-8")).hexdigest()
        with get_db() as conn:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                cur.execute("SELECT * FROM crm.read_api_keys WHERE api_key_prefix = %s", (prefix,))
                candidates = cur.fetchall()

        matched = None
        for c in candidates:
            if hmac.compare_digest(c["api_key_hash"], incoming_hash):
                matched = dict(c)
                break

        if not matched:
            _log_access(key_id=None, prefix=prefix, ip=ip, path=path, query_params=qparams, status_code=401, error_msg="hash mismatch")
            raise HTTPException(401, "API key de lectura inválida.")

        key_id = str(matched["id"])
        if matched.get("revoked_at"):
            _log_access(key_id=key_id, prefix=prefix, ip=ip, path=path, query_params=qparams, status_code=401, error_msg="revoked")
            raise HTTPException(401, "API key revocada.")
        if not matched.get("activo"):
            _log_access(key_id=key_id, prefix=prefix, ip=ip, path=path, query_params=qparams, status_code=401, error_msg="disabled")
            raise HTTPException(401, "API key desactivada.")
        if matched.get("expires_at") and matched["expires_at"] < datetime.now(timezone.utc):
            _log_access(key_id=key_id, prefix=prefix, ip=ip, path=path, query_params=qparams, status_code=401, error_msg="expired")
            raise HTTPException(401, "API key expirada.")

        wl = matched.get("ip_whitelist") or []
        if wl and (not ip or not _ip_allowed(ip, wl)):
            _log_access(key_id=key_id, prefix=prefix, ip=ip, path=path, query_params=qparams, status_code=403, error_msg="ip forbidden")
            raise HTTPException(403, "IP no autorizada para esta API key.")

        scopes = set(matched.get("scopes") or [])
        if required_scope not in scopes:
            _log_access(key_id=key_id, prefix=prefix, ip=ip, path=path, query_params=qparams, status_code=403, error_msg=f"missing scope {required_scope}")
            raise HTTPException(403, f"Esta API key no tiene permiso '{required_scope}'.")

        limit_pm = int(matched.get("rate_limit_per_minute") or 60)
        if not _check_rate_limit(key_id, limit_pm):
            _log_access(key_id=key_id, prefix=prefix, ip=ip, path=path, query_params=qparams, status_code=429, error_msg="rate limit")
            raise HTTPException(429, f"Rate limit excedido ({limit_pm}/min).")

        _log_access(key_id=key_id, prefix=prefix, ip=ip, path=path, query_params=qparams, status_code=200)
        return matched

    return _dep


# ---------------------------------------------------------------------------
# Admin CRUD: /api/admin/read-api-keys
# ---------------------------------------------------------------------------

class ReadKeyCreateIn(BaseModel):
    nombre: str = Field(..., min_length=2, max_length=120)
    descripcion: Optional[str] = None
    scopes: list[str] = Field(default_factory=lambda: ["leads:read", "leads:export", "leads:history"])
    rate_limit_per_minute: int = Field(60, ge=1, le=1000)
    ip_whitelist: Optional[list[str]] = None
    expires_at: Optional[str] = None


class ReadKeyUpdateIn(BaseModel):
    nombre: Optional[str] = None
    descripcion: Optional[str] = None
    scopes: Optional[list[str]] = None
    rate_limit_per_minute: Optional[int] = Field(None, ge=1, le=1000)
    ip_whitelist: Optional[list[str]] = None
    activo: Optional[bool] = None
    expires_at: Optional[str] = None


def _serialize_admin_key(row: dict, plain: Optional[str] = None) -> dict:
    out = {
        "id": str(row["id"]),
        "nombre": row["nombre"],
        "descripcion": row.get("descripcion"),
        "api_key_prefix": row["api_key_prefix"],
        "scopes": list(row.get("scopes") or []),
        "rate_limit_per_minute": row.get("rate_limit_per_minute") or 60,
        "ip_whitelist": list(row.get("ip_whitelist") or []),
        "activo": bool(row.get("activo")),
        "request_count": int(row.get("request_count") or 0),
        "last_used_at": row["last_used_at"].isoformat() if row.get("last_used_at") else None,
        "expires_at": row["expires_at"].isoformat() if row.get("expires_at") else None,
        "revoked_at": row["revoked_at"].isoformat() if row.get("revoked_at") else None,
        "created_at": row["created_at"].isoformat() if row.get("created_at") else None,
    }
    if plain is not None:
        out["api_key_plain"] = plain
    return out


def _clean_scopes(scopes: list[str]) -> list[str]:
    clean = [s.strip() for s in (scopes or []) if s and s.strip() in ALLOWED_SCOPES]
    if not clean:
        raise HTTPException(400, f"Debes seleccionar al menos un permiso válido ({', '.join(sorted(ALLOWED_SCOPES))}).")
    return sorted(set(clean))


@admin_router.get("")
def list_read_keys(_admin: TokenData = Depends(check_permission("integraciones.manage"))):
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT * FROM crm.read_api_keys ORDER BY created_at DESC")
            return [_serialize_admin_key(dict(r)) for r in cur.fetchall()]


@admin_router.post("", status_code=201)
def create_read_key(
    data: ReadKeyCreateIn,
    admin: TokenData = Depends(check_permission("integraciones.manage")),
):
    scopes = _clean_scopes(data.scopes)
    full_key, prefix, key_hash = _generate_key()
    wl = [x.strip() for x in (data.ip_whitelist or []) if x and x.strip()] or None
    exp_val = data.expires_at.strip() if data.expires_at and data.expires_at.strip() else None

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                INSERT INTO crm.read_api_keys (
                    nombre, descripcion, api_key_prefix, api_key_hash,
                    scopes, rate_limit_per_minute, ip_whitelist, expires_at, created_by
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s::timestamptz, %s::uuid)
                RETURNING *
                """,
                (
                    data.nombre.strip(),
                    data.descripcion.strip() if data.descripcion else None,
                    prefix,
                    key_hash,
                    scopes,
                    data.rate_limit_per_minute,
                    wl,
                    exp_val,
                    admin.user_id,
                ),
            )
            created = dict(cur.fetchone())
        conn.commit()
    return _serialize_admin_key(created, plain=full_key)


@admin_router.patch("/{key_id}")
def update_read_key(
    key_id: str,
    data: ReadKeyUpdateIn,
    _admin: TokenData = Depends(check_permission("integraciones.manage")),
):
    sent = data.model_dump(exclude_unset=True)
    if not sent:
        raise HTTPException(400, "Sin cambios")
    sets, params = [], []
    if "nombre" in sent and sent["nombre"]:
        sets.append("nombre = %s")
        params.append(sent["nombre"].strip())
    if "descripcion" in sent:
        sets.append("descripcion = %s")
        params.append(sent["descripcion"].strip() if sent["descripcion"] else None)
    if "scopes" in sent and sent["scopes"] is not None:
        sets.append("scopes = %s")
        params.append(_clean_scopes(sent["scopes"]))
    if "rate_limit_per_minute" in sent and sent["rate_limit_per_minute"] is not None:
        sets.append("rate_limit_per_minute = %s")
        params.append(int(sent["rate_limit_per_minute"]))
    if "ip_whitelist" in sent:
        wl = [x.strip() for x in (sent["ip_whitelist"] or []) if x and x.strip()] or None
        sets.append("ip_whitelist = %s")
        params.append(wl)
    if "activo" in sent and sent["activo"] is not None:
        sets.append("activo = %s")
        params.append(bool(sent["activo"]))
    if "expires_at" in sent:
        exp_val = sent["expires_at"].strip() if sent["expires_at"] and sent["expires_at"].strip() else None
        sets.append("expires_at = %s::timestamptz")
        params.append(exp_val)
    sets.append("updated_at = NOW()")
    params.append(key_id)

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"UPDATE crm.read_api_keys SET {', '.join(sets)} WHERE id = %s::uuid RETURNING *",
                params,
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(404, "API key de lectura no encontrada")
        conn.commit()
    return _serialize_admin_key(dict(row))


@admin_router.post("/{key_id}/regenerate")
def regenerate_read_key(
    key_id: str,
    _admin: TokenData = Depends(check_permission("integraciones.manage")),
):
    full_key, prefix, key_hash = _generate_key()
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                UPDATE crm.read_api_keys
                SET api_key_prefix = %s,
                    api_key_hash = %s,
                    revoked_at = NULL,
                    activo = TRUE,
                    updated_at = NOW()
                WHERE id = %s::uuid
                RETURNING *
                """,
                (prefix, key_hash, key_id),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(404, "API key de lectura no encontrada")
        conn.commit()
    return _serialize_admin_key(dict(row), plain=full_key)


@admin_router.post("/{key_id}/revoke")
def revoke_read_key(
    key_id: str,
    _admin: TokenData = Depends(check_permission("integraciones.manage")),
):
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                UPDATE crm.read_api_keys
                SET activo = FALSE, revoked_at = NOW(), updated_at = NOW()
                WHERE id = %s::uuid
                RETURNING *
                """,
                (key_id,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(404, "API key de lectura no encontrada")
        conn.commit()
    return _serialize_admin_key(dict(row))


@admin_router.delete("/{key_id}")
def delete_read_key(
    key_id: str,
    _admin: TokenData = Depends(check_permission("integraciones.manage")),
):
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM crm.read_api_keys WHERE id = %s::uuid RETURNING id", (key_id,))
            if not cur.fetchone():
                raise HTTPException(404, "API key de lectura no encontrada")
        conn.commit()
    return {"message": "API key eliminada"}


@admin_router.get("/{key_id}/logs")
def list_read_key_logs(
    key_id: str,
    limit: int = Query(100, ge=1, le=500),
    _admin: TokenData = Depends(check_permission("integraciones.manage")),
):
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT id, ip, method, path, query_params, status_code, error_msg, created_at::text AS created_at
                FROM crm.read_api_key_logs
                WHERE key_id = %s::uuid
                ORDER BY id DESC
                LIMIT %s
                """,
                (key_id, limit),
            )
            return {"items": [dict(r) for r in cur.fetchall()]}


# ---------------------------------------------------------------------------
# Public Read-Only Endpoints: /api/read/*
# ---------------------------------------------------------------------------

def _build_read_leads_where(
    *,
    estado_id: Optional[int],
    fuente_id: Optional[int],
    supervisor_id: Optional[str],
    asesor_id: Optional[str],
    fecha_desde: Optional[str],
    fecha_hasta: Optional[str],
    updated_desde: Optional[str],
    search: Optional[str],
) -> tuple[str, list]:
    parts = ["l.activo = TRUE", "l.merged_into IS NULL"]
    params: list = []
    if estado_id is not None:
        parts.append("l.estado_id = %s")
        params.append(estado_id)
    if fuente_id is not None:
        parts.append("l.fuente_id = %s")
        params.append(fuente_id)
    if supervisor_id and supervisor_id.strip():
        parts.append("l.supervisor_id = %s::uuid")
        params.append(supervisor_id.strip())
    if asesor_id and asesor_id.strip():
        parts.append("l.asesor_id = %s::uuid")
        params.append(asesor_id.strip())
    if fecha_desde and fecha_desde.strip():
        parts.append("(l.created_at AT TIME ZONE 'America/Lima')::date >= %s::date")
        params.append(fecha_desde.strip())
    if fecha_hasta and fecha_hasta.strip():
        parts.append("(l.created_at AT TIME ZONE 'America/Lima')::date <= %s::date")
        params.append(fecha_hasta.strip())
    if updated_desde and updated_desde.strip():
        parts.append("l.updated_at >= %s::timestamptz")
        params.append(updated_desde.strip())
    if search and search.strip():
        pat = f"%{search.strip()}%"
        parts.append(
            "(TRIM(COALESCE(l.nombres,'') || ' ' || COALESCE(l.apellidos,'')) ILIKE %s "
            "OR COALESCE(l.telefono,'') ILIKE %s OR COALESCE(l.dni,'') ILIKE %s "
            "OR COALESCE(l.email,'') ILIKE %s)"
        )
        params.extend([pat, pat, pat, pat])
    return " AND ".join(parts), params


@read_router.get("/leads")
def read_leads(
    estado_id: Optional[int] = Query(None),
    fuente_id: Optional[int] = Query(None),
    supervisor_id: Optional[str] = Query(None),
    asesor_id: Optional[str] = Query(None),
    fecha_desde: Optional[str] = Query(None),
    fecha_hasta: Optional[str] = Query(None),
    updated_desde: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    _key: dict = Depends(require_read_api_key("leads:read")),
):
    """Lista paginada de leads en JSON (solo lectura)."""
    where_sql, params = _build_read_leads_where(
        estado_id=estado_id, fuente_id=fuente_id,
        supervisor_id=supervisor_id, asesor_id=asesor_id,
        fecha_desde=fecha_desde, fecha_hasta=fecha_hasta,
        updated_desde=updated_desde, search=search,
    )
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(f"SELECT COUNT(*)::int AS total FROM crm.leads l WHERE {where_sql}", params)
            total = (cur.fetchone() or {}).get("total", 0)

            cur.execute(
                f"""
                SELECT
                    l.id,
                    l.nombres,
                    l.apellidos,
                    TRIM(COALESCE(l.nombres,'') || ' ' || COALESCE(l.apellidos,'')) AS nombre_completo,
                    l.telefono,
                    l.email,
                    l.dni,
                    l.tipo_documento,
                    l.ciudad,
                    l.trabajo,
                    l.estado_id,
                    e.nombre AS estado_nombre,
                    l.subestado_id,
                    sub.nombre AS subestado_nombre,
                    l.calidad,
                    l.fuente_id,
                    f.nombre AS fuente_nombre,
                    l.campana,
                    l.anuncio,
                    l.conjunto,
                    l.asesor_id::text AS asesor_id,
                    TRIM(COALESCE(ua.first_name,'') || ' ' || COALESCE(ua.last_name,'')) AS asesor_nombre,
                    l.supervisor_id::text AS supervisor_id,
                    TRIM(COALESCE(us.first_name,'') || ' ' || COALESCE(us.last_name,'')) AS supervisor_nombre,
                    l.sede_id::text AS sede_id,
                    sed.nombre AS sede_nombre,
                    l.proyecto,
                    l.estrategia,
                    l.ficha_tecnica,
                    COALESCE(l.ficha_tecnica_completada, FALSE) AS ficha_tecnica_completada,
                    l.fecha_proxima_gestion::text AS fecha_proxima_gestion,
                    l.accion_proxima_gestion,
                    l.motivo_perdida,
                    l.tipo_cierre,
                    l.legal_estado,
                    l.created_at::text AS fecha_creacion,
                    l.updated_at::text AS updated_at,
                    (
                        SELECT MAX(c.fecha_cita)::text
                        FROM crm.contactos c
                        WHERE c.lead_id = l.id AND c.fecha_cita IS NOT NULL
                    ) AS fecha_cita,
                    (
                        SELECT MAX(ts)::text FROM (
                            SELECT created_at AS ts FROM crm.contactos WHERE lead_id = l.id
                            UNION ALL
                            SELECT fecha_llamada FROM crm.llamadas WHERE lead_id = l.id
                        ) _act
                    ) AS ultima_actividad
                FROM crm.leads l
                LEFT JOIN crm.estados_lead e ON e.id = l.estado_id
                LEFT JOIN crm.lead_subestados sub ON sub.id = l.subestado_id
                LEFT JOIN crm.fuentes f ON f.id = l.fuente_id
                LEFT JOIN auth.users ua ON ua.id = l.asesor_id
                LEFT JOIN auth.users us ON us.id = l.supervisor_id
                LEFT JOIN crm.sedes sed ON sed.id = l.sede_id
                WHERE {where_sql}
                ORDER BY l.id DESC
                LIMIT %s OFFSET %s
                """,
                params + [limit, offset],
            )
            items = [dict(r) for r in cur.fetchall()]

    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "items": items,
    }


@read_router.get("/leads/exportar")
def export_leads_readonly(
    estado_id: Optional[int] = Query(None),
    fuente_id: Optional[int] = Query(None),
    supervisor_id: Optional[str] = Query(None),
    asesor_id: Optional[str] = Query(None),
    fecha_desde: Optional[str] = Query(None),
    fecha_hasta: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    limit: int = Query(5000, ge=1, le=10000),
    offset: int = Query(0, ge=0),
    _key: dict = Depends(require_read_api_key("leads:export")),
):
    """Exporta los leads filtrados a Excel (.xlsx) usando API key de solo lectura."""
    import openpyxl
    from openpyxl.styles import Font, PatternFill

    where_sql, params = _build_read_leads_where(
        estado_id=estado_id, fuente_id=fuente_id,
        supervisor_id=supervisor_id, asesor_id=asesor_id,
        fecha_desde=fecha_desde, fecha_hasta=fecha_hasta,
        updated_desde=None, search=search,
    )
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"""
                SELECT
                    l.id,
                    TRIM(COALESCE(l.nombres,'') || ' ' || COALESCE(l.apellidos,'')) AS nombre_completo,
                    l.telefono, l.email, l.dni,
                    e.nombre AS estado, sub.nombre AS subestado, l.calidad,
                    f.nombre AS fuente, l.campana,
                    TRIM(COALESCE(ua.first_name,'') || ' ' || COALESCE(ua.last_name,'')) AS asesor,
                    TRIM(COALESCE(us.first_name,'') || ' ' || COALESCE(us.last_name,'')) AS supervisor,
                    l.proyecto,
                    l.fecha_proxima_gestion::text AS fecha_proxima_gestion,
                    l.accion_proxima_gestion,
                    l.created_at::text AS fecha_creacion,
                    l.updated_at::text AS updated_at
                FROM crm.leads l
                LEFT JOIN crm.estados_lead e ON e.id = l.estado_id
                LEFT JOIN crm.lead_subestados sub ON sub.id = l.subestado_id
                LEFT JOIN crm.fuentes f ON f.id = l.fuente_id
                LEFT JOIN auth.users ua ON ua.id = l.asesor_id
                LEFT JOIN auth.users us ON us.id = l.supervisor_id
                WHERE {where_sql}
                ORDER BY l.id DESC
                LIMIT %s OFFSET %s
                """,
                params + [limit, offset],
            )
            rows = cur.fetchall()

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Leads"
    headers = [
        "ID", "Nombre Completo", "Teléfono", "Email", "DNI",
        "Estado", "Subestado", "Calidad", "Fuente", "Campaña",
        "Asesor", "Supervisor", "Proyecto",
        "Fecha Próx. Gestión", "Acción Próx. Gestión", "Fecha Creación", "Últ. Actualización",
    ]
    fill = PatternFill(start_color="1F1D5C", end_color="1F1D5C", fill_type="solid")
    font = Font(bold=True, color="FFFFFF")
    for idx, h in enumerate(headers, start=1):
        c = ws.cell(row=1, column=idx, value=h)
        c.fill = fill
        c.font = font

    for r_idx, r in enumerate(rows, start=2):
        vals = [
            r["id"], r["nombre_completo"], r["telefono"] or "", r["email"] or "", r["dni"] or "",
            r["estado"] or "", r["subestado"] or "", r["calidad"] or "", r["fuente"] or "", r["campana"] or "",
            r["asesor"] or "", r["supervisor"] or "", r["proyecto"] or "",
            r["fecha_proxima_gestion"] or "", r["accion_proxima_gestion"] or "",
            r["fecha_creacion"] or "", r["updated_at"] or "",
        ]
        for c_idx, v in enumerate(vals, start=1):
            ws.cell(row=r_idx, column=c_idx, value=v)

    out = io.BytesIO()
    wb.save(out)
    out.seek(0)
    return StreamingResponse(
        out,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="leads_readonly_{date.today().isoformat()}.xlsx"'},
    )


@read_router.get("/leads/{lead_id}")
def read_lead_detail(
    lead_id: int,
    _key: dict = Depends(require_read_api_key("leads:read")),
):
    """Detalle completo de un lead específico (solo lectura)."""
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT
                    l.id, l.nombres, l.apellidos, l.telefono, l.email, l.dni, l.tipo_documento,
                    l.ciudad, l.trabajo, l.observaciones,
                    l.estado_id, e.nombre AS estado_nombre,
                    l.subestado_id, sub.nombre AS subestado_nombre,
                    l.calidad, l.fuente_id, f.nombre AS fuente_nombre,
                    l.campana, l.anuncio, l.conjunto,
                    l.asesor_id::text AS asesor_id,
                    TRIM(COALESCE(ua.first_name,'') || ' ' || COALESCE(ua.last_name,'')) AS asesor_nombre,
                    l.supervisor_id::text AS supervisor_id,
                    TRIM(COALESCE(us.first_name,'') || ' ' || COALESCE(us.last_name,'')) AS supervisor_nombre,
                    l.proyecto, l.estrategia, l.ficha_tecnica,
                    COALESCE(l.ficha_tecnica_completada, FALSE) AS ficha_tecnica_completada,
                    l.fecha_proxima_gestion::text AS fecha_proxima_gestion,
                    l.accion_proxima_gestion,
                    l.motivo_perdida, l.motivo_perdida_otro, l.tipo_cierre, l.segunda_voz,
                    l.legal_estado, l.legal_observaciones,
                    l.created_at::text AS fecha_creacion,
                    l.updated_at::text AS updated_at
                FROM crm.leads l
                LEFT JOIN crm.estados_lead e ON e.id = l.estado_id
                LEFT JOIN crm.lead_subestados sub ON sub.id = l.subestado_id
                LEFT JOIN crm.fuentes f ON f.id = l.fuente_id
                LEFT JOIN auth.users ua ON ua.id = l.asesor_id
                LEFT JOIN auth.users us ON us.id = l.supervisor_id
                WHERE l.id = %s AND l.activo = TRUE
                """,
                (lead_id,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(404, "Lead no encontrado")
            return dict(row)


@read_router.get("/leads/{lead_id}/historial-estados")
def read_lead_historial_estados(
    lead_id: int,
    solo_estados: bool = Query(False, description="Si true, retorna únicamente cambios de estado/subestado"),
    limit: int = Query(200, ge=1, le=500),
    _key: dict = Depends(require_read_api_key("leads:history")),
):
    """Historial inalterable de cambios de estado y campos de un lead (solo lectura)."""
    where_campo = "AND campo IN ('estado_id', 'subestado_id')" if solo_estados else ""
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT id FROM crm.leads WHERE id = %s AND activo = TRUE", (lead_id,))
            if not cur.fetchone():
                raise HTTPException(404, "Lead no encontrado")

            cur.execute(
                f"""
                SELECT
                    id, lead_id, usuario_id::text AS usuario_id,
                    usuario_nombre, usuario_rol,
                    campo, campo_label, valor_anterior, valor_nuevo, origen,
                    created_at::text AS created_at
                FROM crm.lead_historial_cambios
                WHERE lead_id = %s {where_campo}
                ORDER BY created_at DESC, id DESC
                LIMIT %s
                """,
                (lead_id, limit),
            )
            cambios = [dict(r) for r in cur.fetchall()]

            cur.execute(
                """
                SELECT
                    c.id, c.lead_id, c.asesor_id::text AS usuario_id,
                    TRIM(COALESCE(u.first_name,'') || ' ' || COALESCE(u.last_name,'')) AS usuario_nombre,
                    c.notas AS descripcion,
                    c.created_at::text AS created_at
                FROM crm.contactos c
                LEFT JOIN auth.users u ON u.id = c.asesor_id
                WHERE c.lead_id = %s AND c.tipo_contacto = 'cambio_estado'
                ORDER BY c.created_at DESC, c.id DESC
                LIMIT %s
                """,
                (lead_id, limit),
            )
            eventos_estado = [dict(r) for r in cur.fetchall()]

    return {
        "lead_id": lead_id,
        "solo_estados": solo_estados,
        "historial_cambios": cambios,
        "eventos_cambio_estado": eventos_estado,
    }


@read_router.get("/historial-estados")
def read_bulk_historial_estados(
    lead_id: Optional[int] = Query(None),
    fecha_desde: Optional[str] = Query(None),
    fecha_hasta: Optional[str] = Query(None),
    solo_estados: bool = Query(True),
    limit: int = Query(200, ge=1, le=1000),
    offset: int = Query(0, ge=0),
    _key: dict = Depends(require_read_api_key("leads:history")),
):
    """Feed global paginado de cambios de estado across todos los leads (solo lectura)."""
    where = ["1=1"]
    params: list = []
    if solo_estados:
        where.append("h.campo IN ('estado_id', 'subestado_id')")
    if lead_id is not None:
        where.append("h.lead_id = %s")
        params.append(lead_id)
    if fecha_desde and fecha_desde.strip():
        where.append("(h.created_at AT TIME ZONE 'America/Lima')::date >= %s::date")
        params.append(fecha_desde.strip())
    if fecha_hasta and fecha_hasta.strip():
        where.append("(h.created_at AT TIME ZONE 'America/Lima')::date <= %s::date")
        params.append(fecha_hasta.strip())

    where_sql = " AND ".join(where)
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"SELECT COUNT(*)::int AS total FROM crm.lead_historial_cambios h WHERE {where_sql}",
                params,
            )
            total = (cur.fetchone() or {}).get("total", 0)
            cur.execute(
                f"""
                SELECT
                    h.id, h.lead_id,
                    TRIM(COALESCE(l.nombres,'') || ' ' || COALESCE(l.apellidos,'')) AS lead_nombre,
                    l.telefono AS lead_telefono,
                    h.usuario_id::text AS usuario_id,
                    h.usuario_nombre, h.usuario_rol,
                    h.campo, h.campo_label, h.valor_anterior, h.valor_nuevo,
                    h.origen, h.created_at::text AS created_at
                FROM crm.lead_historial_cambios h
                JOIN crm.leads l ON l.id = h.lead_id
                WHERE {where_sql}
                ORDER BY h.created_at DESC, h.id DESC
                LIMIT %s OFFSET %s
                """,
                params + [limit, offset],
            )
            items = [dict(r) for r in cur.fetchall()]

    return {"total": total, "limit": limit, "offset": offset, "items": items}


@read_router.get("/catalogos")
def read_catalogos(_key: dict = Depends(require_read_api_key("leads:read"))):
    """Catálogos maestros (estados, subestados y fuentes) para mapeo de integraciones."""
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT id, nombre, color_hex, es_final, orden FROM crm.estados_lead ORDER BY orden, id")
            estados = [dict(r) for r in cur.fetchall()]
            cur.execute("SELECT id, estado_id, nombre, orden FROM crm.lead_subestados WHERE activo = TRUE ORDER BY estado_id, orden")
            subestados = [dict(r) for r in cur.fetchall()]
            cur.execute("SELECT id, nombre, categoria, es_red_social FROM crm.fuentes WHERE activo = TRUE ORDER BY orden, nombre")
            fuentes = [dict(r) for r in cur.fetchall()]
    return {"estados": estados, "subestados": subestados, "fuentes": fuentes}
