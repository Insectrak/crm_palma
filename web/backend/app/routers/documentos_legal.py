"""
documentos_legal.py — Checklist Documental de Separación/Venta y Bandeja Legal (Sebastián).

Centraliza en el CRM la carga de documentos eliminando el envío informal por WhatsApp:
  - Separación (3 obligatorios): DNI del cliente, Voucher de depósito, Recibo firmado por el cliente.
  - Venta / Contrato Legal (6 obligatorios): Ficha del cliente, Ficha UIF, DNI, Cotización, Recibo de servicios, Contrato.
"""
from __future__ import annotations

from datetime import datetime
import io
import logging
import os
from pathlib import Path
import re
import tempfile
from typing import Optional
import zipfile

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, Response
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel
from starlette.background import BackgroundTask

from app.auth.jwt import get_current_user
from app.auth.permissions import can_view_all_data, has_permission
from app.auth.schemas import TokenData
from app.database import get_db

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/documentos-legal", tags=["Documentos y Bandeja Legal"])

MAX_FILE_BYTES = 100 * 1024 * 1024  # 100 MB por documento/imagen
UPLOADS_ROOT = Path(os.environ.get("UPLOADS_RESPALDO_DIR", "/app/uploads_respaldo"))

_CARPETA_Y_PREFIJO = {
    "contrato": ("Contratos", "CTR"),
    "contrato_definitivo": ("Contratos", "CTR"),
    "recibo_separacion": ("Recibos", "REC"),
    "recibo_servicios": ("Recibos", "REC"),
    "voucher_deposito": ("Separaciones", "SEP"),
    "ficha_cliente": ("Fichas", "FCH"),
    "ficha_uif": ("Fichas", "FCH"),
    "dni_cliente": ("Fichas", "FCH"),
    "cotizacion": ("Fichas", "FCH"),
}


def _resolve_folder_and_prefix(etapa: str, tipo: str) -> tuple[str, str]:
    if tipo in _CARPETA_Y_PREFIJO:
        carpeta, pref = _CARPETA_Y_PREFIJO[tipo]
        if etapa == "separacion" and tipo == "dni_cliente":
            return ("Separaciones", "SEP")
        return (carpeta, pref)
    if etapa == "separacion":
        return ("Separaciones", "SEP")
    if etapa == "venta":
        return ("Contratos", "CTR")
    return ("Fichas", "FCH")


def _safe_filename(name: str) -> str:
    clean = re.sub(r"[^A-Za-z0-9._-]+", "_", (name or "archivo.bin").strip())
    return clean[:120] or "archivo.bin"


def _store_document_file(cur, lead_id: int, etapa: str, tipo: str, filename: str, raw_bytes: bytes) -> tuple[int, str, str, str]:
    """Genera código correlativo, guarda en carpeta del módulo / expediente numerado y retorna (doc_id, codigo, carpeta_modulo, storage_path)."""
    cur.execute("SELECT nextval(pg_get_serial_sequence('crm.lead_documentos', 'id')) AS nid")
    doc_id = int(cur.fetchone()["nid"])
    carpeta_modulo, pref = _resolve_folder_and_prefix(etapa, tipo)
    year = datetime.utcnow().year
    codigo = f"{pref}-{year}-{doc_id:05d}"
    subcarpeta = f"EXP-{int(lead_id):06d}"
    dest_dir = UPLOADS_ROOT / carpeta_modulo / subcarpeta
    dest_dir.mkdir(parents=True, exist_ok=True)
    safe_name = _safe_filename(filename)
    dest_path = dest_dir / f"{codigo}_{safe_name}"
    dest_path.write_bytes(raw_bytes)
    return doc_id, codigo, carpeta_modulo, str(dest_path)

SEPARACION_CHECKLIST = [
    {"code": "dni_cliente", "label": "DNI del cliente", "requiere_firma_cliente": False},
    {"code": "voucher_deposito", "label": "Voucher de depósito", "requiere_firma_cliente": False},
    {
        "code": "recibo_separacion",
        "label": "Recibo de separación firmado por el cliente (no por el asesor)",
        "requiere_firma_cliente": True,
    },
]

VENTA_LEGAL_CHECKLIST = [
    {"code": "ficha_cliente", "label": "Ficha del cliente"},
    {"code": "ficha_uif", "label": "Ficha UIF"},
    {"code": "dni_cliente", "label": "DNI del cliente"},
    {"code": "cotizacion", "label": "Cotización"},
    {"code": "recibo_servicios", "label": "Recibo de servicios"},
    {"code": "contrato", "label": "Contrato"},
]


def _can_review_legal(user: TokenData) -> bool:
    return (
        user.role == "admin"
        or has_permission(user, "legal.review")
        or can_view_all_data(user, "leads")
    )


def _can_access_lead(cur, lead_id: int, user: TokenData) -> bool:
    if _can_review_legal(user):
        cur.execute("SELECT id FROM crm.leads WHERE id = %s AND activo = TRUE", (lead_id,))
        return cur.fetchone() is not None
    if user.role == "supervisor":
        cur.execute(
            """
            SELECT id FROM crm.leads l
            WHERE l.id = %s AND l.activo = TRUE
              AND (
                  l.supervisor_id = %s::uuid OR l.asesor_id = %s::uuid
                  OR l.asesor_id IN (SELECT asesor_id FROM crm.equipos WHERE supervisor_id = %s::uuid AND activo = TRUE)
              )
            """,
            (lead_id, user.user_id, user.user_id, user.user_id),
        )
        return cur.fetchone() is not None
    cur.execute(
        "SELECT id FROM crm.leads WHERE id = %s AND asesor_id = %s::uuid AND activo = TRUE",
        (lead_id, user.user_id),
    )
    return cur.fetchone() is not None


def _build_checklist_status(docs: list[dict], required: list[dict], check_signature: bool = False) -> dict:
    by_code: dict[str, dict] = {}
    for d in docs:
        code = d["tipo_documento"]
        if code not in by_code:
            by_code[code] = d

    items = []
    completed = 0
    for req in required:
        doc = by_code.get(req["code"])
        ok = doc is not None
        if ok and check_signature and req.get("requiere_firma_cliente"):
            ok = bool(doc.get("firmado_por_cliente"))
        if ok:
            completed += 1
        items.append({
            "code": req["code"],
            "label": req["label"],
            "requiere_firma_cliente": bool(req.get("requiere_firma_cliente")),
            "completado": ok,
            "documento": doc,
        })

    total = len(required)
    return {
        "completados": completed,
        "total": total,
        "completo": completed == total,
        "items": items,
    }


@router.get("/lead/{lead_id}")
def get_lead_documentos(lead_id: int, current_user: TokenData = Depends(get_current_user)):
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            if not _can_access_lead(cur, lead_id, current_user):
                raise HTTPException(status_code=404, detail="Lead no encontrado o sin permiso")

            cur.execute(
                """
                SELECT id, legal_estado, legal_observaciones, legal_revisado_at::text AS legal_revisado_at
                FROM crm.leads WHERE id = %s
                """,
                (lead_id,),
            )
            lead_info = dict(cur.fetchone() or {})

            cur.execute(
                """
                SELECT
                    d.id, d.lead_id, d.separacion_id, d.etapa, d.tipo_documento,
                    d.nombre_archivo, d.content_type, d.tamano_bytes,
                    d.codigo_correlativo, d.carpeta_modulo, d.storage_path,
                    d.firmado_por_cliente, d.estado_revision, d.observacion_legal,
                    d.revisado_at::text AS revisado_at, d.created_at::text AS created_at,
                    TRIM(COALESCE(u.first_name,'') || ' ' || COALESCE(u.last_name,'')) AS subido_por_nombre
                FROM crm.lead_documentos d
                LEFT JOIN auth.users u ON u.id = d.subido_por
                WHERE d.lead_id = %s
                ORDER BY d.created_at DESC, d.id DESC
                """,
                (lead_id,),
            )
            docs = [dict(r) for r in cur.fetchall()]

    sep_docs = [d for d in docs if d["etapa"] == "separacion" or d["tipo_documento"] == "dni_cliente"]
    venta_docs = [d for d in docs if d["etapa"] == "venta" or d["tipo_documento"] == "dni_cliente"]
    contrato_def = next((d for d in docs if d["tipo_documento"] == "contrato_definitivo"), None)

    return {
        "lead_id": lead_id,
        "legal_estado": lead_info.get("legal_estado") or "sin_enviar",
        "legal_observaciones": lead_info.get("legal_observaciones"),
        "legal_revisado_at": lead_info.get("legal_revisado_at"),
        "checklist_separacion": _build_checklist_status(sep_docs, SEPARACION_CHECKLIST, check_signature=True),
        "checklist_venta": _build_checklist_status(venta_docs, VENTA_LEGAL_CHECKLIST),
        "contrato_definitivo": contrato_def,
        "documentos": docs,
    }


@router.post("/lead/{lead_id}/upload", status_code=201)
async def upload_lead_documento(
    lead_id: int,
    etapa: str = Form("separacion"),
    tipo_documento: str = Form(...),
    firmado_por_cliente: bool = Form(False),
    separacion_id: Optional[int] = Form(None),
    file: UploadFile = File(...),
    current_user: TokenData = Depends(get_current_user),
):
    etapa_clean = etapa.strip().lower()
    if etapa_clean not in ("separacion", "venta", "general"):
        raise HTTPException(status_code=400, detail="etapa debe ser 'separacion', 'venta' o 'general'")

    tipo_clean = tipo_documento.strip().lower()
    if tipo_clean == "recibo_separacion" and not firmado_por_cliente:
        raise HTTPException(
            status_code=400,
            detail="El recibo de separación debe confirmar obligatoriamente que está firmado por el cliente (no por el asesor).",
        )

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="El archivo está vacío")
    if len(raw_bytes) > MAX_FILE_BYTES:
        raise HTTPException(status_code=400, detail="El archivo supera el límite máximo permitido de 100 MB")

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            if not _can_access_lead(cur, lead_id, current_user):
                raise HTTPException(status_code=404, detail="Lead no encontrado o sin permiso")

            filename = file.filename or f"{tipo_clean}.pdf"
            doc_id, codigo, carpeta_modulo, storage_path = _store_document_file(
                cur, lead_id, etapa_clean, tipo_clean, filename, raw_bytes
            )

            cur.execute(
                """
                INSERT INTO crm.lead_documentos (
                    id, lead_id, separacion_id, etapa, tipo_documento,
                    nombre_archivo, content_type, tamano_bytes, contenido,
                    storage_path, codigo_correlativo, carpeta_modulo,
                    firmado_por_cliente, subido_por
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, NULL, %s, %s, %s, %s, %s::uuid)
                RETURNING id, lead_id, etapa, tipo_documento, nombre_archivo,
                          tamano_bytes, codigo_correlativo, carpeta_modulo,
                          firmado_por_cliente, estado_revision, created_at::text AS created_at
                """,
                (
                    doc_id,
                    lead_id,
                    separacion_id,
                    etapa_clean,
                    tipo_clean,
                    filename,
                    file.content_type or "application/octet-stream",
                    len(raw_bytes),
                    storage_path,
                    codigo,
                    carpeta_modulo,
                    bool(firmado_por_cliente),
                    current_user.user_id,
                ),
            )
            created = dict(cur.fetchone())
        conn.commit()

    return {"message": "Documento cargado correctamente al expediente", "documento": created}


@router.get("/archivo/{doc_id}")
def download_documento(doc_id: int, current_user: TokenData = Depends(get_current_user)):
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT * FROM crm.lead_documentos WHERE id = %s", (doc_id,))
            doc = cur.fetchone()
            if not doc:
                raise HTTPException(status_code=404, detail="Documento no encontrado")
            if not _can_access_lead(cur, doc["lead_id"], current_user):
                raise HTTPException(status_code=403, detail="Sin permiso para acceder a este documento")

    storage_path = doc.get("storage_path")
    fname = doc["nombre_archivo"] or "documento"
    media_type = doc["content_type"] or "application/octet-stream"
    if media_type == "application/octet-stream" and fname.lower().endswith(".pdf"):
        media_type = "application/pdf"
    if storage_path and Path(storage_path).is_file():
        return FileResponse(
            path=storage_path,
            media_type=media_type,
            filename=fname,
            content_disposition_type="inline",
        )
    if doc.get("contenido") is not None:
        return Response(
            content=bytes(doc["contenido"]),
            media_type=media_type,
            headers={"Content-Disposition": f'inline; filename="{fname}"'},
        )
    raise HTTPException(status_code=404, detail="Archivo físico no disponible en el servidor")


@router.delete("/archivo/{doc_id}")
def delete_documento(doc_id: int, current_user: TokenData = Depends(get_current_user)):
    storage_to_remove: Optional[str] = None
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT id, lead_id, estado_revision, storage_path FROM crm.lead_documentos WHERE id = %s", (doc_id,))
            doc = cur.fetchone()
            if not doc:
                raise HTTPException(status_code=404, detail="Documento no encontrado")
            if not _can_access_lead(cur, doc["lead_id"], current_user):
                raise HTTPException(status_code=403, detail="Sin permiso")
            if doc["estado_revision"] == "aprobado" and not _can_review_legal(current_user):
                raise HTTPException(status_code=400, detail="No se puede eliminar un documento ya aprobado por Legal")
            storage_to_remove = doc.get("storage_path")
            cur.execute("DELETE FROM crm.lead_documentos WHERE id = %s", (doc_id,))
        conn.commit()
    if storage_to_remove:
        try:
            Path(storage_to_remove).unlink(missing_ok=True)
        except Exception:  # noqa: BLE001
            pass
    return {"message": "Documento eliminado"}


@router.get("/respaldo-zip")
def download_respaldo_zip(current_user: TokenData = Depends(get_current_user)):
    """Exporta un archivo ZIP en archivo temporal (sin saturar RAM) con todas las carpetas de respaldo por módulo y expediente."""
    if not (_can_review_legal(current_user) or current_user.role in ("admin", "supervisor")):
        raise HTTPException(status_code=403, detail="Solo Legal, Supervisores o Gerencia pueden descargar el respaldo.")

    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".zip")
    tmp_path = tmp.name
    tmp.close()

    try:
        with zipfile.ZipFile(tmp_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            if UPLOADS_ROOT.exists():
                for file_path in sorted(UPLOADS_ROOT.rglob("*")):
                    if file_path.is_file():
                        zf.write(file_path, arcname=str(file_path.relative_to(UPLOADS_ROOT)).replace("\\", "/"))
            # Incluir también archivos heredados almacenados únicamente en PostgreSQL BYTEA
            with get_db() as conn:
                with conn.cursor(cursor_factory=RealDictCursor) as cur:
                    cur.execute(
                        """
                        SELECT id, lead_id, etapa, tipo_documento, nombre_archivo,
                               codigo_correlativo, carpeta_modulo, contenido
                        FROM crm.lead_documentos
                        WHERE storage_path IS NULL AND contenido IS NOT NULL
                        ORDER BY id ASC
                        """
                    )
                    for row in cur.fetchall():
                        carpeta = row.get("carpeta_modulo")
                        if not carpeta:
                            carpeta, pref = _resolve_folder_and_prefix(row["etapa"], row["tipo_documento"])
                        else:
                            _, pref = _resolve_folder_and_prefix(row["etapa"], row["tipo_documento"])
                        cod = row.get("codigo_correlativo") or f"{pref}-{row['id']:05d}"
                        arc = f"{carpeta}/EXP-{int(row['lead_id']):06d}/{cod}_{_safe_filename(row['nombre_archivo'])}"
                        zf.writestr(arc, bytes(row["contenido"]))
    except Exception:
        Path(tmp_path).unlink(missing_ok=True)
        raise

    stamp = datetime.utcnow().strftime("%Y%m%d_%H%M")
    return FileResponse(
        path=tmp_path,
        media_type="application/zip",
        filename=f"respaldo_documental_{stamp}.zip",
        background=BackgroundTask(lambda p=tmp_path: Path(p).unlink(missing_ok=True)),
    )


@router.post("/lead/{lead_id}/enviar-legal")
def enviar_expediente_a_legal(lead_id: int, current_user: TokenData = Depends(get_current_user)):
    data = get_lead_documentos(lead_id, current_user)
    chk = data["checklist_venta"]
    if not chk["completo"]:
        faltantes = [it["label"] for it in chk["items"] if not it["completado"]]
        raise HTTPException(
            status_code=400,
            detail={
                "message": "Faltan documentos obligatorios para enviar el expediente a Legal.",
                "missing_docs": faltantes,
            },
        )
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                UPDATE crm.leads
                SET legal_estado = 'en_revision',
                    legal_observaciones = NULL,
                    updated_at = NOW()
                WHERE id = %s
                RETURNING TRIM(COALESCE(nombres,'') || ' ' || COALESCE(apellidos,'')) AS nombre
                """,
                (lead_id,),
            )
            lrow = cur.fetchone()
            cur.execute(
                """
                SELECT u.id::text AS uid
                FROM auth.users u
                LEFT JOIN auth.roles r ON r.id = u.role_id
                WHERE u.is_active = TRUE
                  AND (
                      u.role = 'admin'
                      OR COALESCE((r.permissions->>'legal.review')::boolean, FALSE) = TRUE
                  )
                """
            )
            legal_recipients = [r["uid"] for r in cur.fetchall()]
        conn.commit()

    if legal_recipients:
        try:
            from app.services import notification_service
            lead_name = (lrow or {}).get("nombre") or f"Lead #{lead_id}"
            for uid in legal_recipients:
                notification_service.notify(
                    "lead_created",
                    uid,
                    context={"lead_name": f"⚖️ Nuevo expediente para revisión legal: {lead_name}", "lead_id": lead_id},
                    data={"type": "legal_enviado", "lead_id": str(lead_id)},
                )
        except Exception:  # noqa: BLE001
            pass

    return {"message": "Expediente completo enviado a Bandeja Legal", "legal_estado": "en_revision"}


class LegalResolveIn(BaseModel):
    estado: str  # 'aprobado' | 'observado'
    observaciones: Optional[str] = None


@router.get("/bandeja")
def list_bandeja_legal(
    estado: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    current_user: TokenData = Depends(get_current_user),
):
    is_reviewer = _can_review_legal(current_user)
    where = ["l.activo = TRUE"]
    params: list = []

    if not is_reviewer:
        if current_user.role == "supervisor":
            where.append(
                "(l.supervisor_id = %s::uuid OR l.asesor_id = %s::uuid "
                "OR l.asesor_id IN (SELECT asesor_id FROM crm.equipos WHERE supervisor_id = %s::uuid AND activo = TRUE))"
            )
            params.extend([current_user.user_id, current_user.user_id, current_user.user_id])
        else:
            where.append("l.asesor_id = %s::uuid")
            params.append(current_user.user_id)

    if estado and estado.strip():
        where.append("l.legal_estado = %s")
        params.append(estado.strip())
    else:
        where.append(
            "(l.legal_estado <> 'sin_enviar' OR EXISTS (SELECT 1 FROM crm.lead_documentos d WHERE d.lead_id = l.id))"
        )

    if search and search.strip():
        pat = f"%{search.strip()}%"
        where.append(
            "(TRIM(COALESCE(l.nombres,'') || ' ' || COALESCE(l.apellidos,'')) ILIKE %s OR COALESCE(l.dni,'') ILIKE %s)"
        )
        params.extend([pat, pat])

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"""
                SELECT
                    l.id AS lead_id,
                    TRIM(COALESCE(l.nombres,'') || ' ' || COALESCE(l.apellidos,'')) AS cliente_nombre,
                    l.dni AS cliente_dni,
                    l.telefono AS cliente_telefono,
                    e.nombre AS estado_crm,
                    TRIM(COALESCE(ua.first_name,'') || ' ' || COALESCE(ua.last_name,'')) AS asesor_nombre,
                    l.legal_estado,
                    l.legal_observaciones,
                    l.legal_revisado_at::text AS legal_revisado_at,
                    (SELECT COUNT(DISTINCT d.tipo_documento)::int FROM crm.lead_documentos d WHERE d.lead_id = l.id AND (d.etapa = 'venta' OR d.tipo_documento = 'dni_cliente') AND d.tipo_documento <> 'contrato_definitivo') AS docs_venta_count,
                    (SELECT COUNT(DISTINCT d.tipo_documento)::int FROM crm.lead_documentos d WHERE d.lead_id = l.id AND (d.etapa = 'separacion' OR d.tipo_documento = 'dni_cliente')) AS docs_sep_count,
                    (SELECT d.id FROM crm.lead_documentos d WHERE d.lead_id = l.id AND d.tipo_documento = 'contrato_definitivo' ORDER BY d.created_at DESC, d.id DESC LIMIT 1) AS contrato_definitivo_id,
                    (SELECT d.codigo_correlativo FROM crm.lead_documentos d WHERE d.lead_id = l.id AND d.tipo_documento = 'contrato_definitivo' ORDER BY d.created_at DESC, d.id DESC LIMIT 1) AS contrato_definitivo_codigo,
                    (SELECT MAX(d.created_at)::text FROM crm.lead_documentos d WHERE d.lead_id = l.id) AS ultima_carga_at
                FROM crm.leads l
                LEFT JOIN crm.estados_lead e ON e.id = l.estado_id
                LEFT JOIN auth.users ua ON ua.id = l.asesor_id
                WHERE {' AND '.join(where)}
                ORDER BY
                    CASE l.legal_estado WHEN 'en_revision' THEN 0 WHEN 'observado' THEN 1 WHEN 'sin_enviar' THEN 2 ELSE 3 END,
                    ultima_carga_at DESC NULLS LAST,
                    l.id DESC
                LIMIT 300
                """,
                params,
            )
            items = [dict(r) for r in cur.fetchall()]

    resumen = {
        "total": len(items),
        "en_revision": sum(1 for i in items if i["legal_estado"] == "en_revision"),
        "observado": sum(1 for i in items if i["legal_estado"] == "observado"),
        "aprobado": sum(1 for i in items if i["legal_estado"] == "aprobado"),
    }
    return {"resumen": resumen, "items": items}


@router.post("/bandeja/{lead_id}/resolver")
def resolver_expediente_legal(
    lead_id: int,
    data: LegalResolveIn,
    current_user: TokenData = Depends(get_current_user),
):
    if not _can_review_legal(current_user):
        raise HTTPException(status_code=403, detail="Solo Legal o Administración puede aprobar u observar expedientes.")

    est = (data.estado or "").strip().lower()
    if est not in ("aprobado", "observado"):
        raise HTTPException(status_code=400, detail="estado debe ser 'aprobado' o 'observado'")
    if est == "observado" and not (data.observaciones and data.observaciones.strip()):
        raise HTTPException(status_code=400, detail="Debe indicar el detalle de la observación para el asesor")

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                "SELECT id, asesor_id::text AS asesor_id, TRIM(COALESCE(nombres,'') || ' ' || COALESCE(apellidos,'')) AS nombre FROM crm.leads WHERE id = %s",
                (lead_id,),
            )
            lead_row = cur.fetchone()
            if not lead_row:
                raise HTTPException(status_code=404, detail="Lead no encontrado")

            cur.execute(
                """
                UPDATE crm.leads
                SET legal_estado = %s,
                    legal_observaciones = %s,
                    legal_revisado_por = %s::uuid,
                    legal_revisado_at = NOW(),
                    updated_at = NOW()
                WHERE id = %s
                """,
                (est, data.observaciones.strip() if data.observaciones else None, current_user.user_id, lead_id),
            )
            cur.execute(
                """
                UPDATE crm.lead_documentos
                SET estado_revision = %s,
                    observacion_legal = %s,
                    revisado_por = %s::uuid,
                    revisado_at = NOW(),
                    updated_at = NOW()
                WHERE lead_id = %s AND etapa = 'venta'
                """,
                (est, data.observaciones.strip() if data.observaciones else None, current_user.user_id, lead_id),
            )
        conn.commit()

    if lead_row.get("asesor_id"):
        try:
            from app.services import notification_service
            msg = f"⚖️ Legal {est.upper()}: {lead_row['nombre']}"
            if est == "observado" and data.observaciones:
                msg += f" · {data.observaciones.strip()[:80]}"
            notification_service.notify(
                "lead_created",
                lead_row["asesor_id"],
                context={"lead_name": msg, "lead_id": lead_id},
                data={"type": "legal_revision", "lead_id": str(lead_id)},
            )
        except Exception:  # noqa: BLE001
            pass

    return {"message": f"Expediente marcado como {est}", "legal_estado": est}


@router.post("/bandeja/{lead_id}/subir-contrato-definitivo", status_code=201)
async def subir_contrato_definitivo(
    lead_id: int,
    file: UploadFile = File(...),
    current_user: TokenData = Depends(get_current_user),
):
    """Legal (Sebastián) carga el contrato definitivo validado al expediente para descarga/impresión del asesor."""
    if not _can_review_legal(current_user):
        raise HTTPException(status_code=403, detail="Solo Legal o Administración puede subir el contrato definitivo.")

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="El archivo está vacío")
    if len(raw_bytes) > MAX_FILE_BYTES:
        raise HTTPException(status_code=400, detail="El archivo supera el límite máximo permitido de 100 MB")

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                "SELECT id, asesor_id::text AS asesor_id, TRIM(COALESCE(nombres,'') || ' ' || COALESCE(apellidos,'')) AS nombre FROM crm.leads WHERE id = %s",
                (lead_id,),
            )
            lead_row = cur.fetchone()
            if not lead_row:
                raise HTTPException(status_code=404, detail="Lead no encontrado")

            filename = file.filename or f"contrato_definitivo_lead_{lead_id}.pdf"
            doc_id, codigo, carpeta_modulo, storage_path = _store_document_file(
                cur, lead_id, "venta", "contrato_definitivo", filename, raw_bytes
            )

            cur.execute(
                """
                INSERT INTO crm.lead_documentos (
                    id, lead_id, etapa, tipo_documento,
                    nombre_archivo, content_type, tamano_bytes, contenido,
                    storage_path, codigo_correlativo, carpeta_modulo,
                    firmado_por_cliente, estado_revision, revisado_por, revisado_at, subido_por
                )
                VALUES (%s, %s, 'venta', 'contrato_definitivo', %s, %s, %s, NULL, %s, %s, %s, TRUE, 'aprobado', %s::uuid, NOW(), %s::uuid)
                RETURNING id, lead_id, etapa, tipo_documento, nombre_archivo, tamano_bytes,
                          codigo_correlativo, carpeta_modulo, estado_revision, created_at::text AS created_at
                """,
                (
                    doc_id,
                    lead_id,
                    filename,
                    file.content_type or "application/pdf",
                    len(raw_bytes),
                    storage_path,
                    codigo,
                    carpeta_modulo,
                    current_user.user_id,
                    current_user.user_id,
                ),
            )
            created = dict(cur.fetchone())

            cur.execute(
                """
                UPDATE crm.leads
                SET legal_estado = 'aprobado',
                    legal_revisado_por = %s::uuid,
                    legal_revisado_at = NOW(),
                    updated_at = NOW()
                WHERE id = %s
                """,
                (current_user.user_id, lead_id),
            )
        conn.commit()

    if lead_row.get("asesor_id"):
        try:
            from app.services import notification_service
            notification_service.notify(
                "lead_created",
                lead_row["asesor_id"],
                context={
                    "lead_name": f"📄 Contrato definitivo listo para descargar ({lead_row['nombre']})",
                    "lead_id": lead_id,
                },
                data={"type": "contrato_definitivo_listo", "lead_id": str(lead_id)},
            )
        except Exception:  # noqa: BLE001
            pass

    return {"message": "Contrato definitivo cargado y expediente aprobado", "documento": created}
