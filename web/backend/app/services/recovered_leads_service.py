"""
Servicio para Leads Recuperados:
1. Regla de graduación a Cartera regular (Leads) al lograr cita, seguimiento u
   oportunidad futura.
2. Regla configurable de límite de tiempo en Leads Recuperados (por defecto
   3 meses) antes de retornar automáticamente a Bolsa TMK.
"""
from __future__ import annotations

import json
import logging
from typing import Iterable, Optional

from psycopg2.extras import RealDictCursor

from app.database import get_db

logger = logging.getLogger(__name__)

_ACCENT_TRANS = str.maketrans("áéíóúüñÁÉÍÓÚÜÑ", "aeiouunAEIOUUN")

RETENCION_SETTING_KEY = "recuperados_retencion_config"

DEFAULT_RECUPERADOS_RETENCION_CONFIG = {
    "enabled": True,
    "valor_tiempo": 3,
    "unidad_tiempo": "meses",  # 'meses' | 'dias'
    "solo_sin_actividad_reciente": False,
    "estado_destino_id": None,
    "respetar_gestion_admin": True,
}


def normalize_estado_text(nombre: Optional[str]) -> str:
    """Normaliza un nombre de estado a minúsculas sin tildes."""
    if not nombre:
        return ""
    return nombre.strip().lower().translate(_ACCENT_TRANS)


def is_graduation_estado_name(nombre: Optional[str]) -> bool:
    """Retorna TRUE si el estado representa cita, seguimiento, oportunidad futura o avance comercial."""
    norm = normalize_estado_text(nombre)
    if not norm:
        return False

    if any(
        kw in norm
        for kw in (
            "cita",
            "agendad",
            "seguimiento",
            "negociacion",
            "visita",
            "calificado",
            "reserv",
            "separac",
            "matr",
            "ganad",
            "cierr",
            "venta",
        )
    ):
        return True

    if "oportunidad" in norm:
        return True
    if "futur" in norm and "pasad" not in norm:
        return True

    return False


def maybe_promote_recovered_leads(
    cur,
    lead_ids: int | Iterable[int],
    *,
    estado_id: Optional[int] = None,
    estado_nombre: Optional[str] = None,
    has_cita: bool = False,
    has_proxima_accion: bool = False,
    user=None,
    user_id: Optional[str] = None,
    origen: str = "graduacion_recuperado",
) -> list[int]:
    """Promueve a cartera regular los leads recuperados que califican.

    Devuelve la lista de IDs promovidos en esta operación.
    """
    if isinstance(lead_ids, int):
        ids = [lead_ids]
    else:
        ids = [int(x) for x in lead_ids if x is not None]
    if not ids:
        return []

    resolved_nombre = estado_nombre
    if not resolved_nombre and estado_id is not None:
        cur.execute("SELECT nombre FROM crm.estados_lead WHERE id = %s", (estado_id,))
        row = cur.fetchone()
        if row:
            resolved_nombre = row["nombre"] if isinstance(row, dict) else row[0]

    qualifies = (
        bool(has_cita)
        or bool(has_proxima_accion)
        or is_graduation_estado_name(resolved_nombre)
    )
    if not qualifies:
        return []

    actor_id = user_id or (getattr(user, "user_id", None) if user else None)

    cur.execute(
        """
        UPDATE crm.leads
        SET promovido_a_cartera = TRUE,
            fecha_promocion_cartera = NOW(),
            promovido_por = COALESCE(%s::uuid, promovido_por),
            updated_at = NOW()
        WHERE id = ANY(%s)
          AND COALESCE(es_recuperado, FALSE) = TRUE
          AND COALESCE(promovido_a_cartera, FALSE) = FALSE
        RETURNING id
        """,
        (actor_id, ids),
    )
    rows = cur.fetchall()
    promoted_ids = [r["id"] if isinstance(r, dict) else r[0] for r in rows]

    if promoted_ids and user is not None:
        try:
            from app.services import lead_history_service

            for lid in promoted_ids:
                lead_history_service.record_field_change(
                    cur,
                    lead_id=lid,
                    user=user,
                    campo="cartera_recuperados",
                    campo_label="Cartera de Lead",
                    valor_anterior="Leads Recuperados",
                    valor_nuevo="Leads (Cartera Regular)",
                    origen=origen,
                )
        except Exception as exc:  # noqa: BLE001
            logger.debug("[recovered_leads] historial promocion fallo: %s", exc)

    return promoted_ids



# ─── REGLA CONFIGURABLE DE LÍMITE DE TIEMPO EN LEADS RECUPERADOS → BOLSA TMK ───


def _ensure_settings_table(cur) -> None:
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS public.app_settings (
            key         TEXT PRIMARY KEY,
            value       JSONB NOT NULL,
            updated_at  TIMESTAMPTZ DEFAULT NOW()
        );
        """
    )


def _normalize_retencion_config(raw: Optional[dict]) -> dict:
    cfg = dict(DEFAULT_RECUPERADOS_RETENCION_CONFIG)
    if isinstance(raw, dict):
        cfg.update(raw)

    cfg["enabled"] = bool(cfg.get("enabled", True))
    try:
        valor = int(cfg.get("valor_tiempo") or 3)
    except (TypeError, ValueError):
        valor = 3
    cfg["valor_tiempo"] = max(1, min(3650, valor))

    unidad = str(cfg.get("unidad_tiempo") or "meses").strip().lower()
    cfg["unidad_tiempo"] = "dias" if unidad in ("dias", "días", "dia", "día", "days") else "meses"
    cfg["solo_sin_actividad_reciente"] = bool(cfg.get("solo_sin_actividad_reciente", False))

    dest_id = cfg.get("estado_destino_id")
    try:
        cfg["estado_destino_id"] = int(dest_id) if dest_id not in (None, "", 0, "0") else None
    except (TypeError, ValueError):
        cfg["estado_destino_id"] = None

    cfg["respetar_gestion_admin"] = bool(cfg.get("respetar_gestion_admin", True))
    return cfg


def get_recuperados_retencion_config(cur=None) -> dict:
    """Lee la regla configurable de retención en Leads Recuperados desde public.app_settings."""

    def _read(c) -> dict:
        _ensure_settings_table(c)
        c.execute("SELECT value FROM public.app_settings WHERE key = %s", (RETENCION_SETTING_KEY,))
        row = c.fetchone()
        raw = row["value"] if (row and isinstance(row, dict)) else (row[0] if row else None)
        if isinstance(raw, str):
            try:
                raw = json.loads(raw)
            except Exception:  # noqa: BLE001
                raw = None
        return _normalize_retencion_config(raw)

    if cur is not None:
        return _read(cur)

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as c:
            return _read(c)


def save_recuperados_retencion_config(config_dict: dict, cur=None) -> dict:
    """Guarda (upsert) la regla de retención en public.app_settings."""
    normalized = _normalize_retencion_config(config_dict)

    def _save(c) -> dict:
        _ensure_settings_table(c)
        c.execute(
            """
            INSERT INTO public.app_settings (key, value, updated_at)
            VALUES (%s, %s::jsonb, NOW())
            ON CONFLICT (key) DO UPDATE
                SET value = EXCLUDED.value,
                    updated_at = NOW()
            """,
            (RETENCION_SETTING_KEY, json.dumps(normalized)),
        )
        return normalized

    if cur is not None:
        return _save(cur)

    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as c:
            saved = _save(c)
        conn.commit()
        return saved


def _resolve_bolsa_tmk_estado(cur, configured_estado_id: Optional[int]) -> tuple[Optional[int], str]:
    """Resuelve el estado destino para devolver leads vencidos a Bolsa TMK."""
    if configured_estado_id is not None:
        cur.execute("SELECT id, nombre FROM crm.estados_lead WHERE id = %s", (configured_estado_id,))
        row = cur.fetchone()
        if row:
            return (row["id"], row["nombre"]) if isinstance(row, dict) else (row[0], row[1])

    cur.execute(
        """
        SELECT id, nombre
        FROM crm.estados_lead
        WHERE TRIM(nombre) ILIKE 'No contesta / Bolsa de reciclaje'
           OR TRIM(nombre) ILIKE 'No contesta / Bolsa TMK'
           OR nombre ILIKE '%%Bolsa de reciclaje%%'
           OR nombre ILIKE '%%Bolsa TMK%%'
        ORDER BY orden ASC, id ASC
        LIMIT 1
        """
    )
    row = cur.fetchone()
    if row:
        return (row["id"], row["nombre"]) if isinstance(row, dict) else (row[0], row[1])
    return None, "Bolsa TMK"


def _has_gestion_especial_admin_col(cur) -> bool:
    cur.execute(
        """
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'crm'
          AND table_name = 'leads'
          AND column_name = 'gestion_especial_admin'
        LIMIT 1
        """
    )
    return bool(cur.fetchone())


def _query_expired_recovered_leads(cur, config: dict, limit: int = 200) -> tuple[list[dict], int]:
    """Retorna (muestra de leads vencidos, total de candidatos vencidos)."""
    valor = int(config["valor_tiempo"])
    unit_sql = "days" if config["unidad_tiempo"] == "dias" else "months"

    ref_ts_expr = "COALESCE(l.fecha_recuperacion, l.reassigned_at, l.updated_at, l.created_at)"
    if config.get("solo_sin_actividad_reciente"):
        ref_ts_expr = """GREATEST(
            COALESCE(l.fecha_recuperacion, l.reassigned_at, l.created_at),
            COALESCE(
                (
                    SELECT MAX(ts)
                    FROM (
                        SELECT c.created_at AS ts
                        FROM crm.contactos c
                        WHERE c.lead_id = l.id
                          AND c.tipo_contacto NOT IN ('cambio_estado', 'cambio_fuente', 'sistema', 'reasignacion')
                        UNION ALL
                        SELECT ll.fecha_llamada AS ts
                        FROM crm.llamadas ll
                        WHERE ll.lead_id = l.id
                    ) _act
                ),
                '1970-01-01'::timestamptz
            )
        )"""

    ga_clause = ""
    if config.get("respetar_gestion_admin", True) and _has_gestion_especial_admin_col(cur):
        ga_clause = "AND COALESCE(l.gestion_especial_admin, FALSE) = FALSE"

    where_sql = f"""
        l.activo = TRUE
        AND l.merged_into IS NULL
        AND COALESCE(l.es_recuperado, FALSE) = TRUE
        AND COALESCE(l.promovido_a_cartera, FALSE) = FALSE
        AND COALESCE(e.nombre, '') NOT ILIKE '%%Matr%%'
        AND COALESCE(e.nombre, '') NOT ILIKE '%%Ganad%%'
        {ga_clause}
        AND {ref_ts_expr} <= NOW() - (%s || ' {unit_sql}')::interval
    """

    cur.execute(
        f"""
        SELECT COUNT(*) AS total
        FROM crm.leads l
        LEFT JOIN crm.estados_lead e ON e.id = l.estado_id
        WHERE {where_sql}
        """,
        (str(valor),),
    )
    cnt_row = cur.fetchone()
    total_candidatos = int((cnt_row["total"] if isinstance(cnt_row, dict) else cnt_row[0]) or 0)

    cur.execute(
        f"""
        SELECT
            l.id,
            l.nombres,
            l.apellidos,
            l.telefono,
            l.asesor_id::text AS asesor_id,
            l.estado_id,
            l.origen_recuperacion,
            l.fecha_recuperacion::text AS fecha_recuperacion,
            e.nombre AS estado_nombre,
            TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) AS asesor_nombre,
            {ref_ts_expr}::text AS fecha_referencia
        FROM crm.leads l
        LEFT JOIN crm.estados_lead e ON e.id = l.estado_id
        LEFT JOIN auth.users u ON u.id = l.asesor_id
        WHERE {where_sql}
        ORDER BY {ref_ts_expr} ASC, l.id ASC
        LIMIT %s
        """,
        (str(valor), limit),
    )
    rows = [dict(r) for r in (cur.fetchall() or [])]
    return rows, total_candidatos


def preview_recuperados_vencidos(limit: int = 25) -> dict:
    """Previsualiza leads en Leads Recuperados que excedieron el límite de tiempo."""
    with get_db() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            config = get_recuperados_retencion_config(cur)
            _, dest_nombre = _resolve_bolsa_tmk_estado(cur, config.get("estado_destino_id"))
            muestra, total_candidatos = _query_expired_recovered_leads(cur, config, limit=limit)
            return {
                "enabled": config["enabled"],
                "valor_tiempo": config["valor_tiempo"],
                "unidad_tiempo": config["unidad_tiempo"],
                "solo_sin_actividad_reciente": config["solo_sin_actividad_reciente"],
                "estado_destino_nombre": dest_nombre,
                "total_candidatos": total_candidatos,
                "muestra": muestra,
            }


def procesar_retencion_leads_recuperados(force: bool = False) -> dict:
    """Devuelve a Bolsa TMK los leads recuperados que excedieron el tiempo límite configurado."""
    try:
        with get_db() as conn:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                config = get_recuperados_retencion_config(cur)
                if not force and not config.get("enabled", True):
                    return {
                        "ok": True,
                        "enabled": False,
                        "total_candidatos": 0,
                        "total_movidos": 0,
                    }

                dest_estado_id, dest_estado_nombre = _resolve_bolsa_tmk_estado(
                    cur, config.get("estado_destino_id")
                )
                leads_vencidos, total_candidatos = _query_expired_recovered_leads(cur, config, limit=200)
                if not leads_vencidos:
                    return {
                        "ok": True,
                        "enabled": bool(config.get("enabled", True)),
                        "valor_tiempo": config["valor_tiempo"],
                        "unidad_tiempo": config["unidad_tiempo"],
                        "estado_destino_nombre": dest_estado_nombre,
                        "total_candidatos": 0,
                        "total_movidos": 0,
                    }

                valor = config["valor_tiempo"]
                unidad_lbl = (
                    ("día" if valor == 1 else "días")
                    if config["unidad_tiempo"] == "dias"
                    else ("mes" if valor == 1 else "meses")
                )

                from app.services import lead_history_service

                movidos = 0
                for lead in leads_vencidos:
                    lid = lead["id"]
                    old_aid = lead.get("asesor_id")
                    old_eid = lead.get("estado_id")
                    target_eid = dest_estado_id if dest_estado_id is not None else old_eid

                    cur.execute(
                        """
                        UPDATE crm.leads
                        SET
                            previous_asesor_id = COALESCE(%s::uuid, previous_asesor_id),
                            asesor_id = NULL,
                            estado_id = COALESCE(%s, estado_id),
                            es_recuperado = FALSE,
                            origen_recuperacion = NULL,
                            fecha_recuperacion = NULL,
                            promovido_a_cartera = FALSE,
                            fecha_promocion_cartera = NULL,
                            promovido_por = NULL,
                            atencion_prioritaria = FALSE,
                            updated_at = NOW()
                        WHERE id = %s
                        """,
                        (old_aid, target_eid, lid),
                    )

                    if old_aid:
                        cur.execute(
                            """
                            INSERT INTO crm.asignaciones_log (
                                lead_id, asesor_anterior, asesor_nuevo, asignado_por, motivo
                            ) VALUES (%s, %s::uuid, NULL, NULL, 'vencimiento_recuperados_bolsa_tmk')
                            """,
                            (lid, old_aid),
                        )
                        cur.execute(
                            "UPDATE crm.wa_conversations SET asesor_id = NULL WHERE lead_id = %s",
                            (lid,),
                        )

                    nota = (
                        f"🔄 Retorno automático a Bolsa TMK ({dest_estado_nombre}): "
                        f"cumplió límite de {valor} {unidad_lbl} en Leads Recuperados sin avanzar a cita, seguimiento ni oportunidad futura."
                    )
                    cur.execute(
                        """
                        INSERT INTO crm.contactos (lead_id, asesor_id, tipo_contacto, notas)
                        VALUES (%s, %s::uuid, 'reasignacion', %s)
                        """,
                        (lid, old_aid, nota),
                    )

                    try:
                        new_fields = {"asesor_id": None}
                        if target_eid != old_eid:
                            new_fields["estado_id"] = target_eid
                        lead_history_service.record_lead_updates(
                            cur,
                            lead_id=lid,
                            user=None,
                            old_lead={"asesor_id": old_aid, "estado_id": old_eid},
                            new_fields=new_fields,
                            origin="vencimiento_recuperados_bolsa_tmk",
                        )
                        lead_history_service.record_field_change(
                            cur,
                            lead_id=lid,
                            user=None,
                            campo="cartera_recuperados",
                            campo_label="Cartera de Lead",
                            valor_anterior="Leads Recuperados",
                            valor_nuevo=f"Bolsa TMK ({dest_estado_nombre})",
                            origen="vencimiento_recuperados_bolsa_tmk",
                        )
                    except Exception:  # noqa: BLE001
                        pass

                    movidos += 1

                conn.commit()
                logger.info(
                    "[Recuperados-Retención] %d/%d leads devueltos a Bolsa TMK (%s %s).",
                    movidos,
                    total_candidatos,
                    valor,
                    unidad_lbl,
                )
                return {
                    "ok": True,
                    "enabled": bool(config.get("enabled", True)),
                    "valor_tiempo": valor,
                    "unidad_tiempo": config["unidad_tiempo"],
                    "estado_destino_nombre": dest_estado_nombre,
                    "total_candidatos": total_candidatos,
                    "total_movidos": movidos,
                }
    except Exception as exc:  # noqa: BLE001
        logger.exception("[Recuperados-Retención] Error ejecutando ciclo: %s", exc)
        return {
            "ok": False,
            "error": str(exc),
            "total_movidos": 0,
        }
