"""
integraciones_erp.py — Conector Innosoft ERP y Libro de Reclamaciones Virtual (INDECOPI).
"""
from __future__ import annotations

import json
import logging
import uuid
from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel, Field

from app.auth.jwt import get_current_user, require_admin, require_supervisor_or_admin
from app.auth.schemas import TokenData
from app.database import get_db

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/integraciones-erp", tags=["Innosoft ERP y Libro de Reclamaciones"])


class InnosoftConfigIn(BaseModel):
    enabled: bool = False
    base_url: str = ""
    api_key: Optional[str] = ""
    company_code: str = ""
    auto_sync_on_legal_approve: bool = False


class LibroReclamacionesCreateIn(BaseModel):
    tipo: str = Field(..., pattern="^(reclamo|queja)$")
    fecha_incidente: Optional[str] = None
    sede_proyecto: Optional[str] = None
    consumidor_nombre: str = Field(..., min_length=3, max_length=200)
    consumidor_tipo_doc: str = "DNI"
    consumidor_num_doc: str = Field(..., min_length=6, max_length=25)
    consumidor_domicilio: Optional[str] = None
    consumidor_telefono: str = Field(..., min_length=6, max_length=30)
    consumidor_email: Optional[str] = None
    menor_edad: bool = False
    apoderado_nombre: Optional[str] = None
    bien_contratado: str = Field("inmueble", pattern="^(producto|servicio|inmueble)$")
    monto_reclamado: Optional[float] = None
    descripcion_bien: Optional[str] = None
    detalle_reclamo: str = Field(..., min_length=10, max_length=3000)
    pedido_consumidor: str = Field(..., min_length=5, max_length=2000)


class LibroReclamacionesRespIn(BaseModel):
    estado: str = Field(..., pattern="^(en_revision|respondido|cerrado)$")
    respuesta_empresa: Optional[str] = None


@router.get("/innosoft/config")
def get_innosoft_config(admin: TokenData = Depends(require_admin)):
    defaults = {
        "enabled": False,
        "base_url": "",
        "api_key": "",
        "company_code": "",
        "auto_sync_on_legal_approve": False,
    }
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT value FROM public.app_settings WHERE key = 'innosoft_config' LIMIT 1")
            row = cur.fetchone()
            if row and isinstance(row[0], dict):
                defaults.update(row[0])
    if defaults.get("api_key"):
        defaults["api_key"] = "****" + str(defaults["api_key"])[-4:]
    return defaults


@router.put("/innosoft/config")
def save_innosoft_config(data: InnosoftConfigIn, admin: TokenData = Depends(require_admin)):
    payload = data.model_dump()
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT value FROM public.app_settings WHERE key = 'innosoft_config' LIMIT 1")
            row = cur.fetchone()
            existing = row[0] if row and isinstance(row[0], dict) else {}
            if payload.get("api_key", "").startswith("****"):
                payload["api_key"] = existing.get("api_key", "")
            cur.execute(
                """
                INSERT INTO public.app_settings (key, value, updated_at)
                VALUES ('innosoft_config', %s::jsonb, NOW())
                ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
                """,
                (json.dumps(payload),),
            )
        conn.commit()
    return {"ok": True, "message": "Configuración Innosoft guardada"}


@router.get("/innosoft/logs")
def list_innosoft_logs(admin: TokenData = Depends(require_admin)):
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT id, entidad, referencia_id, lead_id, estado, payload,
                       response_code, response_body, external_id, intentos,
                       created_at::text AS created_at, updated_at::text AS updated_at
                FROM crm.innosoft_sync_log
                ORDER BY id DESC
                LIMIT 100
                """
            )
            return {"items": [dict(r) for r in cur.fetchall()]}


@router.post("/innosoft/sync-lead/{lead_id}")
def sync_lead_to_innosoft(lead_id: int, admin: TokenData = Depends(require_admin)):
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT l.id, l.nombres, l.apellidos, l.dni, l.tipo_documento,
                       l.telefono, l.email, l.proyecto, l.ficha_tecnica, l.legal_estado,
                       TRIM(COALESCE(ua.first_name,'') || ' ' || COALESCE(ua.last_name,'')) AS asesor_nombre
                FROM crm.leads l
                LEFT JOIN auth.users ua ON ua.id = l.asesor_id
                WHERE l.id = %s
                """,
                (lead_id,),
            )
            lead = cur.fetchone()
            if not lead:
                raise HTTPException(status_code=404, detail="Lead no encontrado")

            cur.execute("SELECT value FROM public.app_settings WHERE key = 'innosoft_config' LIMIT 1")
            cfg_row = cur.fetchone()
            cfg = cfg_row["value"] if cfg_row and isinstance(cfg_row["value"], dict) else {}

            payload = {
                "company_code": cfg.get("company_code") or "PALMA_DEL_RIO",
                "crm_lead_id": lead["id"],
                "cliente": {
                    "nombres": lead["nombres"],
                    "apellidos": lead["apellidos"],
                    "tipo_documento": lead.get("tipo_documento") or "DNI",
                    "numero_documento": lead.get("dni") or "",
                    "telefono": lead.get("telefono") or "",
                    "email": lead.get("email") or "",
                },
                "operacion": {
                    "proyecto": lead.get("proyecto") or (lead.get("ficha_tecnica") or {}).get("proyecto_interes") or "",
                    "asesor": lead.get("asesor_nombre") or "",
                    "legal_estado": lead.get("legal_estado") or "sin_enviar",
                },
            }

            estado_sync = "pendiente"
            resp_code = None
            resp_body = "En cola: endpoint Innosoft aún deshabilitado o sin URL configurada."
            ext_id = None

            if cfg.get("enabled") and cfg.get("base_url"):
                import httpx
                url = cfg["base_url"].rstrip("/") + "/api/crm/sync"
                headers = {"Content-Type": "application/json"}
                if cfg.get("api_key"):
                    headers["Authorization"] = f"Bearer {cfg['api_key']}"
                try:
                    r = httpx.post(url, json=payload, headers=headers, timeout=10.0)
                    resp_code = r.status_code
                    resp_body = r.text[:1000]
                    if 200 <= r.status_code < 300:
                        estado_sync = "enviado"
                        try:
                            ext_id = str(r.json().get("external_id") or r.json().get("id") or "")
                        except Exception:
                            pass
                    else:
                        estado_sync = "error"
                except Exception as exc:  # noqa: BLE001
                    estado_sync = "error"
                    resp_body = str(exc)[:500]

            cur.execute(
                """
                INSERT INTO crm.innosoft_sync_log (
                    entidad, referencia_id, lead_id, estado, payload,
                    response_code, response_body, external_id, intentos, created_by
                )
                VALUES ('cliente', %s, %s, %s, %s::jsonb, %s, %s, %s, 1, %s::uuid)
                RETURNING id, estado, response_code, response_body, created_at::text AS created_at
                """,
                (
                    lead_id, lead_id, estado_sync, json.dumps(payload),
                    resp_code, resp_body, ext_id, admin.user_id,
                ),
            )
            log_row = dict(cur.fetchone())
        conn.commit()
    return {"message": f"Sincronización Innosoft registrada ({estado_sync})", "sync": log_row}


@router.post("/libro-reclamaciones/publico", status_code=201)
def crear_reclamo_publico(data: LibroReclamacionesCreateIn):
    """Endpoint público para Libro de Reclamaciones Virtual (INDECOPI Peru)."""
    year = date.today().year
    limite = date.today() + timedelta(days=21)  # ~15 días hábiles

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT COUNT(*)::int AS c FROM crm.libro_reclamaciones WHERE EXTRACT(YEAR FROM created_at) = %s", (year,))
            seq = (cur.fetchone() or {}).get("c", 0) + 1
            codigo = f"LR-{year}-{seq:05d}"

            cur.execute(
                """
                INSERT INTO crm.libro_reclamaciones (
                    codigo_reclamo, tipo, fecha_incidente, sede_proyecto,
                    consumidor_nombre, consumidor_tipo_doc, consumidor_num_doc,
                    consumidor_domicilio, consumidor_telefono, consumidor_email,
                    menor_edad, apoderado_nombre, bien_contratado, monto_reclamado,
                    descripcion_bien, detalle_reclamo, pedido_consumidor, fecha_limite_respuesta
                )
                VALUES (
                    %s, %s, COALESCE(%s::date, CURRENT_DATE), %s,
                    %s, %s, %s,
                    %s, %s, %s,
                    %s, %s, %s, %s,
                    %s, %s, %s, %s::date
                )
                RETURNING id, codigo_reclamo, fecha_limite_respuesta::text AS fecha_limite_respuesta, created_at::text AS created_at
                """,
                (
                    codigo, data.tipo, data.fecha_incidente, data.sede_proyecto,
                    data.consumidor_nombre.strip(), data.consumidor_tipo_doc.strip(), data.consumidor_num_doc.strip(),
                    data.consumidor_domicilio, data.consumidor_telefono.strip(), data.consumidor_email,
                    bool(data.menor_edad), data.apoderado_nombre, data.bien_contratado, data.monto_reclamado,
                    data.descripcion_bien, data.detalle_reclamo.strip(), data.pedido_consumidor.strip(), limite,
                ),
            )
            created = dict(cur.fetchone())
        conn.commit()
    return {
        "message": "Hoja de reclamación registrada conforme a Ley N° 29571 (INDECOPI)",
        **created,
    }


@router.get("/libro-reclamaciones")
def list_libro_reclamaciones(
    estado: Optional[str] = Query(None),
    tipo: Optional[str] = Query(None),
    current_user: TokenData = Depends(require_supervisor_or_admin),
):
    where = ["TRUE"]
    params: list = []
    if estado and estado.strip():
        where.append("estado = %s")
        params.append(estado.strip())
    if tipo and tipo.strip():
        where.append("tipo = %s")
        params.append(tipo.strip())

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"""
                SELECT *,
                       (fecha_limite_respuesta - CURRENT_DATE)::int AS dias_restantes,
                       fecha_incidente::text AS fecha_incidente,
                       fecha_limite_respuesta::text AS fecha_limite_respuesta,
                       respondido_at::text AS respondido_at,
                       created_at::text AS created_at
                FROM crm.libro_reclamaciones
                WHERE {' AND '.join(where)}
                ORDER BY id DESC
                LIMIT 300
                """,
                params,
            )
            items = [dict(r) for r in cur.fetchall()]
    return {"items": items}


@router.post("/libro-reclamaciones/{reclamo_id}/responder")
def responder_reclamo(
    reclamo_id: int,
    data: LibroReclamacionesRespIn,
    admin: TokenData = Depends(require_admin),
):
    if data.estado == "respondido" and not (data.respuesta_empresa and data.respuesta_empresa.strip()):
        raise HTTPException(status_code=400, detail="Debe ingresar el texto de respuesta formal")
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                UPDATE crm.libro_reclamaciones
                SET estado = %s,
                    respuesta_empresa = COALESCE(%s, respuesta_empresa),
                    respondido_at = CASE WHEN %s IN ('respondido', 'cerrado') THEN COALESCE(respondido_at, NOW()) ELSE respondido_at END,
                    respondido_por = %s::uuid,
                    updated_at = NOW()
                WHERE id = %s
                RETURNING id, codigo_reclamo, estado
                """,
                (data.estado, data.respuesta_empresa, data.estado, admin.user_id, reclamo_id),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Registro no encontrado")
        conn.commit()
    return dict(row)
