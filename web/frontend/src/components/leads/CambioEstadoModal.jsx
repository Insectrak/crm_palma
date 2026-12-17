import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { Dialog, DialogHeader, DialogContent } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Calendar, AlertCircle, Lock, UserCheck, CheckCircle2, Clock, Sparkles, Car } from 'lucide-react'
import useAuthStore from '@/store/authStore'
import api from '@/lib/api'
import { isoToLimaLocalInput, limaLocalToIso, tomorrowLimaLocalInput } from '@/lib/utils'

export const MOTIVOS_PERDIDA_OPCIONES = [
  'Descalificado',
  'Venta cerrada',
  'No interesado',
  'Precio / falta de capacidad económica',
  'No califica para financiamiento / crédito',
  'Ubicación / proyecto no se ajusta',
  'Horarios / no se ajusta a sus tiempos',
  'Prefiere a la competencia',
  'No contactar más',
  'Otro',
]

export const ACCIONES_OPORTUNIDAD_FUTURA_OPCIONES = [
  'Llamar para coordinar visita / cierre',
  'Contactar por WhatsApp con promoción / bono',
  'Volver a contactar en nueva etapa / lanzamiento',
  'Reevaluar interés y capacidad de financiamiento',
  'Enviar información actualizada / catálogo',
  'Otro',
]

/**
 * Normaliza texto para comparaciones de estado agnósticas a tildes/mayúsculas.
 */
export function normalizeEstadoNombre(str) {
  if (!str) return ''
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

export function isEstadoSeguimiento(estadoNombre) {
  const norm = normalizeEstadoNombre(estadoNombre)
  return norm.includes('seguimiento') || norm.includes('negociacion') || (norm.includes('visita') && !norm.includes('proyecto'))
}

export function isEstadoVisitaProyecto(estadoNombre) {
  const norm = normalizeEstadoNombre(estadoNombre)
  return norm.includes('visita') && norm.includes('proyecto')
}

export function isEstadoPerdido(estadoNombre) {
  const norm = normalizeEstadoNombre(estadoNombre)
  return norm.includes('perdid') || norm.includes('no interesado') || norm.includes('desist') || norm.includes('descart')
}

export function isEstadoMatricula(estadoNombre) {
  const norm = normalizeEstadoNombre(estadoNombre)
  return norm.includes('matricula') || norm.includes('ganad') || norm.includes('cierr') || norm.includes('venta concretad') || norm.includes('venta cerrad')
}

export function isEstadoOportunidadFutura(estadoNombre) {
  const norm = normalizeEstadoNombre(estadoNombre)
  return norm.includes('oportunidad') || (norm.includes('futur') && !norm.includes('pasad'))
}

/**
 * Obtiene la lista de subestados disponibles según el nombre del estado principal.
 * Si el estado no cuenta con subestados, devuelve un arreglo vacío.
 */
export function getSubestadosForEstado(estadoNombre) {
  if (!estadoNombre) return []
  const norm = normalizeEstadoNombre(estadoNombre)

  if (norm.includes('perdid') || norm.includes('no interesado') || norm.includes('desist') || norm.includes('descart')) {
    return MOTIVOS_PERDIDA_OPCIONES
  }
  if (norm.includes('matr') || norm.includes('ganad') || norm.includes('cierr') || norm.includes('venta concretad') || norm.includes('venta cerrad')) {
    return ['Cierre autónomo', 'Con segunda voz']
  }
  if (norm.includes('oportunidad') || (norm.includes('futur') && !norm.includes('pasad'))) {
    return ACCIONES_OPORTUNIDAD_FUTURA_OPCIONES
  }
  return []
}

/**
 * Determina si un estado requiere modal con formulario específico.
 */
export function requiresFormularioEspecifico(estadoNombre) {
  return (
    isEstadoSeguimiento(estadoNombre) ||
    isEstadoVisitaProyecto(estadoNombre) ||
    isEstadoPerdido(estadoNombre) ||
    isEstadoMatricula(estadoNombre) ||
    isEstadoOportunidadFutura(estadoNombre)
  )
}

export default function CambioEstadoModal({
  open,
  onClose,
  lead,
  targetEstado,
  onConfirm,
  users = [],
}) {
  const { user } = useAuthStore()

  const estadoNombre = targetEstado?.nombre || ''
  const isSeguimiento = isEstadoSeguimiento(estadoNombre)
  const isVisitaProyecto = isEstadoVisitaProyecto(estadoNombre)
  const isPerdido = isEstadoPerdido(estadoNombre)
  const isMatricula = isEstadoMatricula(estadoNombre)
  const isOportunidadFutura = isEstadoOportunidadFutura(estadoNombre)

  // Form states
  const [fechaProximaGestion, setFechaProximaGestion] = useState('')
  const [accionOportunidad, setAccionOportunidad] = useState('')
  const [accionOportunidadOtro, setAccionOportunidadOtro] = useState('')
  const [motivoPerdida, setMotivoPerdida] = useState('')
  const [motivoPerdidaOtro, setMotivoPerdidaOtro] = useState('')
  const [tipoCierre, setTipoCierre] = useState('Cierre autónomo')
  const [segundaVoz, setSegundaVoz] = useState('')
  const [segundaVozOtro, setSegundaVozOtro] = useState('')

  // Movilidad (Visita a proyecto)
  const [proyectosList, setProyectosList] = useState([])
  const [lotesProyecto, setLotesProyecto] = useState([])
  const [movProyecto, setMovProyecto] = useState('')
  const [movProyectoOtro, setMovProyectoOtro] = useState(false)
  const [movFechaVisita, setMovFechaVisita] = useState('')
  const [movQuienesVan, setMovQuienesVan] = useState('')
  const [movNumAcomp, setMovNumAcomp] = useState(1)
  const [movPuntoRecojo, setMovPuntoRecojo] = useState('')
  const [movReferencia, setMovReferencia] = useState('')
  const [movTipoUnidad, setMovTipoUnidad] = useState('Automovil')
  const [movObs, setMovObs] = useState('')

  // Venta cerrada -> Inventario + Comisiones
  const [ventaProyecto, setVentaProyecto] = useState('')
  const [ventaManzana, setVentaManzana] = useState('')
  const [ventaLote, setVentaLote] = useState('')
  const [ventaCostoLote, setVentaCostoLote] = useState('')
  const [ventaMontoInicial, setVentaMontoInicial] = useState('')
  const [ventaPctInicial, setVentaPctInicial] = useState('')
  const [ventaMoneda, setVentaMoneda] = useState('PEN')
  const [comisionPreview, setComisionPreview] = useState(null)

  const [error, setError] = useState(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Inicializar campos con los datos previos del lead cuando abre el modal
  useEffect(() => {
    if (!open) return
    setError(null)
    setIsSubmitting(false)

    // Formatear fecha próxima gestión si existe en lead (ISO -> YYYY-MM-DDTHH:mm en Lima)
    if (lead?.fecha_proxima_gestion) {
      setFechaProximaGestion(isoToLimaLocalInput(lead.fecha_proxima_gestion))
    } else {
      setFechaProximaGestion(tomorrowLimaLocalInput(10, 0))
    }

    if (lead?.accion_proxima_gestion) {
      if (ACCIONES_OPORTUNIDAD_FUTURA_OPCIONES.includes(lead.accion_proxima_gestion)) {
        setAccionOportunidad(lead.accion_proxima_gestion)
        setAccionOportunidadOtro('')
      } else {
        setAccionOportunidad('Otro')
        setAccionOportunidadOtro(lead.accion_proxima_gestion)
      }
    } else {
      setAccionOportunidad('')
      setAccionOportunidadOtro('')
    }

    setMotivoPerdida(lead?.motivo_perdida || '')
    setMotivoPerdidaOtro(lead?.motivo_perdida_otro || '')
    setTipoCierre(lead?.tipo_cierre || 'Cierre autónomo')

    if (lead?.segunda_voz) {
      const matched = users.some(u => {
        const n = u.nombre_completo || `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.username
        return n === lead.segunda_voz
      })
      if (matched || users.length === 0) {
        setSegundaVoz(lead.segunda_voz)
        setSegundaVozOtro('')
      } else {
        setSegundaVoz('__otro__')
        setSegundaVozOtro(lead.segunda_voz)
      }
    } else {
      setSegundaVoz('')
      setSegundaVozOtro('')
    }

    const proyDef = lead?.ficha_tecnica?.proyecto_interes || lead?.proyecto || ''
    setMovProyecto(proyDef)
    setMovProyectoOtro(false)
    setMovFechaVisita(tomorrowLimaLocalInput(10, 0))
    const leadDisplay = lead?.nombre_completo || `${lead?.nombres || ''} ${lead?.apellidos || ''}`.trim() || 'Cliente'
    setMovQuienesVan(`Asesor + ${leadDisplay}`)
    setMovNumAcomp(1)
    setMovPuntoRecojo('')
    setMovReferencia('')
    setMovTipoUnidad('Automovil')
    setMovObs('')

    setVentaProyecto(proyDef)
    setVentaManzana('')
    setVentaLote('')
    setVentaCostoLote('')
    setVentaMontoInicial('')
    setVentaPctInicial('')
    setVentaMoneda('PEN')
    setComisionPreview(null)
  }, [open, lead, targetEstado, users])

  useEffect(() => {
    if (!open || (!isVisitaProyecto && !isMatricula)) return
    api.get('/api/proyectos').then(r => {
      if (Array.isArray(r.data)) setProyectosList(r.data)
    }).catch(() => { })
  }, [open, isVisitaProyecto, isMatricula])

  useEffect(() => {
    if (!open || !isMatricula || !ventaProyecto) {
      setLotesProyecto([])
      return
    }
    api.get('/api/lotes-inventario', { params: { proyecto: ventaProyecto } })
      .then(r => setLotesProyecto(r.data?.items || []))
      .catch(() => setLotesProyecto([]))
  }, [open, isMatricula, ventaProyecto])

  useEffect(() => {
    if (!open || !isMatricula) return
    const costo = parseFloat(ventaCostoLote || 0)
    const pct = parseFloat(ventaPctInicial || 0)
    if (!ventaProyecto || !(costo > 0)) {
      setComisionPreview(null)
      return
    }
    const timer = setTimeout(() => {
      api.get('/api/estrategias-roi/comisiones/preview-calculo', {
        params: {
          proyecto: ventaProyecto,
          costo_lote: costo,
          pct_inicial: Number.isNaN(pct) ? 0 : pct,
          tipo_cierre: tipoCierre || 'Cierre autónomo',
          ...(lead?.asesor_id ? { asesor_id: lead.asesor_id } : {}),
        },
      }).then(r => setComisionPreview(r.data || null)).catch(() => { })
    }, 250)
    return () => clearTimeout(timer)
  }, [open, isMatricula, ventaProyecto, ventaCostoLote, ventaPctInicial, tipoCierre, lead?.asesor_id])

  const handleSubmit = async (e) => {
    if (e) e.preventDefault()
    setError(null)

    const payload = {
      estado_id: targetEstado.id,
    }

    // 1. Validaciones En seguimiento
    if (isSeguimiento) {
      if (!fechaProximaGestion || !fechaProximaGestion.trim()) {
        setError('La fecha y hora de próxima gestión es obligatoria para el estado En seguimiento.')
        return
      }
      payload.fecha_proxima_gestion = limaLocalToIso(fechaProximaGestion)
    }

    // 1b. Validaciones Visita a proyecto (Solicitud de Movilidad)
    if (isVisitaProyecto) {
      if (!movProyecto.trim() || !movFechaVisita || !movQuienesVan.trim() || !movPuntoRecojo.trim()) {
        setError('Para cambiar a Visita a proyecto debes completar Proyecto/Destino, Fecha, Quiénes van y Punto de recojo.')
        return
      }
      const movIso = limaLocalToIso(movFechaVisita)
      if (new Date(movIso).getTime() < Date.now() - 5 * 60 * 1000) {
        setError('No puedes programar una visita con fecha pasada.')
        return
      }
      payload.fecha_proxima_gestion = movIso
      payload.accion_proxima_gestion = `Visita a proyecto ${movProyecto.trim()}`
    }

    // 2. Validaciones Oportunidad Futura
    if (isOportunidadFutura) {
      if (!fechaProximaGestion || !fechaProximaGestion.trim()) {
        setError('La fecha y hora programada es obligatoria para el estado Oportunidad futura.')
        return
      }
      payload.fecha_proxima_gestion = limaLocalToIso(fechaProximaGestion)

      if (!accionOportunidad) {
        setError('Debe seleccionar la acción a realizar en esa fecha.')
        return
      }
      if (accionOportunidad === 'Otro') {
        if (!accionOportunidadOtro || !accionOportunidadOtro.trim()) {
          setError('Debe especificar la acción a realizar en el campo de texto.')
          return
        }
        payload.accion_proxima_gestion = accionOportunidadOtro.trim()
      } else {
        payload.accion_proxima_gestion = accionOportunidad
      }
    }

    // 2. Validaciones Perdido
    if (isPerdido) {
      if (!motivoPerdida) {
        setError('Debe seleccionar un motivo de pérdida.')
        return
      }
      payload.motivo_perdida = motivoPerdida
      if (motivoPerdida === 'Otro') {
        if (!motivoPerdidaOtro || !motivoPerdidaOtro.trim()) {
          setError('Debe digitar el motivo específico en el campo de texto libre.')
          return
        }
        payload.motivo_perdida_otro = motivoPerdidaOtro.trim()
      } else {
        payload.motivo_perdida_otro = null
      }
    }

    // 3. Validaciones Matrícula
    if (isMatricula) {
      if (!tipoCierre) {
        setError('Debe seleccionar el tipo de cierre de forma obligatoria.')
        return
      }
      payload.tipo_cierre = tipoCierre
      if (tipoCierre === 'Con segunda voz') {
        const finalSegundaVoz = (segundaVoz === '__otro__' ? segundaVozOtro : segundaVoz)?.trim()
        if (!finalSegundaVoz) {
          setError('Debe indicar la persona que realizó la segunda voz.')
          return
        }
        payload.segunda_voz = finalSegundaVoz
      } else {
        payload.segunda_voz = null
      }

      if (!ventaProyecto.trim() || !ventaLote.trim() || !(parseFloat(ventaCostoLote || 0) > 0) || ventaMontoInicial === '') {
        setError('Para registrar la venta debes ingresar Proyecto, Lote, Costo del lote y Cuota inicial pagada.')
        return
      }
      payload.venta_proyecto = ventaProyecto.trim()
      payload.venta_manzana = ventaManzana.trim()
      payload.venta_lote = ventaLote.trim()
      payload.venta_costo_lote = parseFloat(ventaCostoLote)
      payload.venta_monto_inicial = parseFloat(ventaMontoInicial || 0)
      payload.venta_pct_inicial = ventaPctInicial !== '' ? parseFloat(ventaPctInicial) : 0
      payload.venta_moneda = ventaMoneda
    }

    setIsSubmitting(true)
    try {
      await onConfirm(payload)
      if (isVisitaProyecto && lead?.id) {
        const clienteNom = lead?.nombre_completo || `${lead?.nombres || ''} ${lead?.apellidos || ''}`.trim() || `Lead #${lead.id}`
        await api.post('/api/movilidad', {
          lead_id: Number(lead.id),
          proyecto: movProyecto.trim(),
          fecha_visita: limaLocalToIso(movFechaVisita),
          punto_recojo: movPuntoRecojo.trim(),
          referencia_recojo: movReferencia.trim() || null,
          num_acompanantes: parseInt(movNumAcomp || '0', 10),
          quienes_van: movQuienesVan.trim(),
          cliente_nombre: clienteNom,
          cliente_telefono: lead?.telefono || null,
          tipo_unidad: movTipoUnidad,
          observaciones: movObs.trim() || null,
        })
      }
      onClose()
    } catch (err) {
      setError(err?.response?.data?.detail || err?.message || 'Error al actualizar el estado.')
    } finally {
      setIsSubmitting(false)
    }
  }

  if (!open || !targetEstado) return null

  return (
    <Dialog open={open} onClose={onClose} size="md">
      <DialogHeader onClose={onClose}>
        <div className="flex items-center gap-2">
          <span
            className="w-3 h-3 rounded-full shrink-0"
            style={{ backgroundColor: targetEstado.color_hex || '#6366f1' }}
          />
          <span>Cambiar estado a <strong className="text-gray-900">{estadoNombre}</strong></span>
        </div>
      </DialogHeader>

      <DialogContent>
        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          {lead && (
            <div className="p-3 bg-gray-50 border border-gray-100 rounded-xl flex items-center justify-between text-xs text-gray-600">
              <div>
                <span className="text-gray-400 block text-[11px]">Lead seleccionado:</span>
                <span className="font-semibold text-gray-800 text-sm">
                  {lead.nombre_completo || lead.nombres || `Lead #${lead.id}`}
                </span>
              </div>
              {lead.telefono && (
                <span className="font-mono text-gray-500 bg-white px-2 py-1 rounded border border-gray-200">
                  {lead.telefono}
                </span>
              )}
            </div>
          )}

          {/* ═════════════════ FORMULARIO: VISITA A PROYECTO (SOLICITUD DE MOVILIDAD) ═════════════════ */}
          {isVisitaProyecto && (() => {
            const proyOpciones = Array.from(new Set(proyectosList.map(p => p.nombre || p).filter(Boolean)))
            const isKnownProyecto = proyOpciones.includes(movProyecto)
            return (
            <div className="space-y-3 bg-amber-50/70 border border-amber-200 rounded-xl p-4">
              <div className="flex items-center justify-between gap-2 text-amber-950 font-semibold text-sm">
                <span className="flex items-center gap-2">
                  <Car size={16} className="text-amber-700" />
                  <span>Solicitud de Movilidad (Aprobación de Supervisores)</span>
                </span>
                <Link
                  to="/movilidad"
                  onClick={onClose}
                  className="text-[11px] font-medium text-indigo-700 hover:underline shrink-0"
                >
                  Ir a Movilidad →
                </Link>
              </div>
              <p className="text-xs text-amber-800">
                Al guardar, la solicitud pasará primero por tu supervisor y luego se aprobará por jefatura para asignar chofer, placa y registrar oficialmente la visita en Agenda.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <Label htmlFor="modal-mov-proyecto" className="text-xs font-semibold text-gray-700">Destino / Proyecto <span className="text-red-500">*</span></Label>
                  {!movProyectoOtro && proyOpciones.length > 0 ? (
                    <select
                      id="modal-mov-proyecto"
                      name="mov_proyecto"
                      required
                      value={isKnownProyecto ? movProyecto : (movProyecto ? '__custom__' : '')}
                      onChange={(e) => {
                        const val = e.target.value
                        if (val === '__otro__') {
                          setMovProyectoOtro(true)
                          setMovProyecto('')
                        } else if (val !== '__custom__') {
                          setMovProyecto(val)
                        }
                      }}
                      className="w-full mt-1 h-9 text-sm border border-gray-300 rounded-md px-2 bg-white"
                    >
                      <option value="">Selecciona un proyecto…</option>
                      {!isKnownProyecto && movProyecto && (
                        <option value="__custom__">{movProyecto}</option>
                      )}
                      {proyOpciones.map(p => <option key={p} value={p}>{p}</option>)}
                      <option value="__otro__">Otro proyecto (especificar)…</option>
                    </select>
                  ) : (
                    <div className="flex gap-1 mt-1">
                      <Input
                        id="modal-mov-proyecto"
                        name="mov_proyecto"
                        required
                        value={movProyecto}
                        onChange={(e) => setMovProyecto(e.target.value)}
                        placeholder="Ej: Illary, Puerto Madero..."
                        className="bg-white h-9 text-sm"
                      />
                      {proyOpciones.length > 0 && (
                        <button
                          type="button"
                          onClick={() => { setMovProyectoOtro(false); setMovProyecto(proyOpciones[0] || '') }}
                          className="px-2 text-[11px] border rounded-md bg-white text-slate-600 hover:bg-slate-50"
                        >
                          Lista
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div>
                  <Label htmlFor="modal-mov-fecha" className="text-xs font-semibold text-gray-700">Fecha y hora del viaje <span className="text-red-500">*</span></Label>
                  <Input
                    id="modal-mov-fecha"
                    name="mov_fecha_visita"
                    type="datetime-local"
                    required
                    min={isoToLimaLocalInput(new Date().toISOString())}
                    value={movFechaVisita}
                    onChange={(e) => setMovFechaVisita(e.target.value)}
                    className="mt-1 bg-white h-9 text-sm"
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="modal-mov-quienes" className="text-xs font-semibold text-gray-700">¿Quiénes van? <span className="text-red-500">*</span></Label>
                <Input
                  id="modal-mov-quienes"
                  name="mov_quienes_van"
                  required
                  value={movQuienesVan}
                  onChange={(e) => setMovQuienesVan(e.target.value)}
                  placeholder="Ej: Asesor + Cliente + Esposa (2 personas)"
                  className="mt-1 bg-white h-9 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <Label htmlFor="modal-mov-recojo" className="text-xs font-semibold text-gray-700">Punto de recojo <span className="text-red-500">*</span></Label>
                  <Input
                    id="modal-mov-recojo"
                    name="mov_punto_recojo"
                    required
                    value={movPuntoRecojo}
                    onChange={(e) => setMovPuntoRecojo(e.target.value)}
                    placeholder="Dirección o referencia exacta"
                    className="mt-1 bg-white h-9 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label htmlFor="modal-mov-acomp" className="text-xs font-semibold text-gray-700">Acompañantes</Label>
                    <Input
                      id="modal-mov-acomp"
                      name="mov_num_acompanantes"
                      type="number" min={0} max={20}
                      value={movNumAcomp}
                      onChange={(e) => setMovNumAcomp(e.target.value)}
                      className="mt-1 bg-white h-9 text-sm"
                    />
                  </div>
                  <div>
                    <Label htmlFor="modal-mov-unidad" className="text-xs font-semibold text-gray-700">Unidad</Label>
                    <select
                      id="modal-mov-unidad"
                      name="mov_tipo_unidad"
                      value={movTipoUnidad}
                      onChange={(e) => setMovTipoUnidad(e.target.value)}
                      className="w-full mt-1 h-9 text-xs border border-gray-300 rounded-md px-2 bg-white"
                    >
                      <option value="Automovil">Automóvil</option>
                      <option value="Camioneta SUV">Camioneta SUV</option>
                      <option value="Van / Minivan">Van / Minivan</option>
                      <option value="Movilidad propia">Movilidad propia</option>
                    </select>
                  </div>
                </div>
              </div>
              <Input
                id="modal-mov-obs"
                name="mov_observaciones"
                value={movObs}
                onChange={(e) => setMovObs(e.target.value)}
                placeholder="Observaciones o referencia adicional (opcional)"
                className="bg-white h-9 text-xs"
              />
            </div>
            )
          })()}

          {/* ═════════════════ FORMULARIO: EN SEGUIMIENTO ═════════════════ */}
          {isSeguimiento && !isVisitaProyecto && (
            <div className="space-y-3 bg-blue-50/50 border border-blue-100 rounded-xl p-4">
              <div className="flex items-center gap-2 text-blue-900 font-medium text-sm">
                <Calendar size={16} className="text-blue-600" />
                <span>Programación de Próxima Acción</span>
              </div>
              <p className="text-xs text-blue-700">
                Es obligatorio registrar la fecha y hora exacta en la que se realizará el próximo contacto. El sistema enviará una alerta 1 hora antes.
              </p>
              <div>
                <Label className="text-xs font-semibold text-gray-700">
                  Fecha y hora de próxima acción <span className="text-red-500">*</span>
                </Label>
                <Input
                  type="datetime-local"
                  value={fechaProximaGestion}
                  onChange={(e) => setFechaProximaGestion(e.target.value)}
                  required
                  className="mt-1 bg-white"
                />
              </div>
            </div>
          )}

          {/* ═════════════════ FORMULARIO: OPORTUNIDAD FUTURA ═════════════════ */}
          {isOportunidadFutura && (
            <div className="space-y-3 bg-purple-50/50 border border-purple-100 rounded-xl p-4">
              <div className="flex items-center gap-2 text-purple-900 font-medium text-sm">
                <Calendar size={16} className="text-purple-600" />
                <span>Programación de Oportunidad Futura</span>
              </div>
              <p className="text-xs text-purple-700">
                Indique la fecha/hora en la que se debe retomar el contacto y la acción específica a realizar en esa fecha.
              </p>

              <div>
                <Label className="text-xs font-semibold text-gray-700">
                  Fecha y hora de próxima acción <span className="text-red-500">*</span>
                </Label>
                <Input
                  type="datetime-local"
                  value={fechaProximaGestion}
                  onChange={(e) => setFechaProximaGestion(e.target.value)}
                  required
                  className="mt-1 bg-white"
                />
              </div>

              <div>
                <Label className="text-xs font-semibold text-gray-700">
                  Acción a realizar en esa fecha <span className="text-red-500">*</span>
                </Label>
                <select
                  value={accionOportunidad}
                  onChange={(e) => {
                    setAccionOportunidad(e.target.value)
                    if (e.target.value !== 'Otro') setAccionOportunidadOtro('')
                  }}
                  required
                  className="w-full mt-1 text-sm border border-gray-300 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                >
                  <option value="">— Seleccionar acción a realizar —</option>
                  {ACCIONES_OPORTUNIDAD_FUTURA_OPCIONES.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              {accionOportunidad === 'Otro' && (
                <div className="pt-1 animate-in fade-in">
                  <Label className="text-xs font-semibold text-gray-700">
                    Especifique la acción <span className="text-red-500">*</span>
                  </Label>
                  <textarea
                    value={accionOportunidadOtro}
                    onChange={(e) => setAccionOportunidadOtro(e.target.value)}
                    rows={2}
                    placeholder="Describa brevemente la acción a realizar…"
                    required
                    className="w-full mt-1 text-sm border border-gray-300 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-2 focus:ring-purple-500 resize-none"
                  />
                </div>
              )}
            </div>
          )}

          {/* ═════════════════ FORMULARIO: PERDIDO ═════════════════ */}
          {isPerdido && (
            <div className="space-y-3 bg-rose-50/50 border border-rose-100 rounded-xl p-4">
              <div className="flex items-center gap-2 text-rose-900 font-medium text-sm">
                <AlertCircle size={16} className="text-rose-600" />
                <span>Motivo de Pérdida</span>
              </div>
              <p className="text-xs text-rose-700">
                Seleccione el motivo principal por el cual se descarta o pierde la oportunidad.
              </p>
              <div>
                <Label className="text-xs font-semibold text-gray-700">
                  Motivo de pérdida <span className="text-red-500">*</span>
                </Label>
                <select
                  value={motivoPerdida}
                  onChange={(e) => setMotivoPerdida(e.target.value)}
                  required
                  className="w-full mt-1 text-sm border border-gray-300 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-rose-500"
                >
                  <option value="">— Seleccionar motivo —</option>
                  {MOTIVOS_PERDIDA_OPCIONES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                  {motivoPerdida && !MOTIVOS_PERDIDA_OPCIONES.includes(motivoPerdida) && (
                    <option key={motivoPerdida} value={motivoPerdida}>
                      {motivoPerdida} (actual)
                    </option>
                  )}
                </select>
              </div>

              {motivoPerdida === 'Otro' && (
                <div className="pt-2 animate-in fade-in">
                  <Label className="text-xs font-semibold text-gray-700">
                    Especifique el motivo <span className="text-red-500">*</span>
                  </Label>
                  <textarea
                    value={motivoPerdidaOtro}
                    onChange={(e) => setMotivoPerdidaOtro(e.target.value)}
                    rows={2}
                    placeholder="Describa brevemente la razón de pérdida…"
                    required
                    className="w-full mt-1 text-sm border border-gray-300 rounded-lg p-2.5 bg-white focus:outline-none focus:ring-2 focus:ring-rose-500 resize-none"
                  />
                </div>
              )}
            </div>
          )}

          {/* ═════════════════ FORMULARIO: MATRÍCULA ═════════════════ */}
          {isMatricula && (
            <div className="space-y-3 bg-emerald-50/50 border border-emerald-100 rounded-xl p-4">
              <div className="flex items-center gap-2 text-emerald-900 font-medium text-sm">
                <UserCheck size={16} className="text-emerald-600" />
                <span>Datos de Venta y Cierre</span>
              </div>

              <div>
                <Label className="text-xs font-semibold text-gray-700">
                  Tipo de cierre <span className="text-red-500">*</span>
                </Label>
                <div className="grid grid-cols-2 gap-2 mt-1.5">
                  <label
                    className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs cursor-pointer transition-all ${tipoCierre === 'Cierre autónomo'
                      ? 'bg-emerald-50 border-emerald-400 font-medium text-emerald-900 shadow-sm'
                      : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
                      }`}
                  >
                    <input
                      type="radio"
                      name="tipo_cierre"
                      value="Cierre autónomo"
                      checked={tipoCierre === 'Cierre autónomo'}
                      onChange={() => setTipoCierre('Cierre autónomo')}
                      className="text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>Cierre autónomo</span>
                  </label>

                  <label
                    className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs cursor-pointer transition-all ${tipoCierre === 'Con segunda voz'
                      ? 'bg-emerald-50 border-emerald-400 font-medium text-emerald-900 shadow-sm'
                      : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
                      }`}
                  >
                    <input
                      type="radio"
                      name="tipo_cierre"
                      value="Con segunda voz"
                      checked={tipoCierre === 'Con segunda voz'}
                      onChange={() => setTipoCierre('Con segunda voz')}
                      className="text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>Con segunda voz</span>
                  </label>
                </div>
              </div>

              {tipoCierre === 'Con segunda voz' && (
                <div className="pt-2 animate-in fade-in">
                  <Label className="text-xs font-semibold text-gray-700">
                    Persona que realizó la segunda voz <span className="text-red-500">*</span>
                  </Label>
                  {users.length > 0 ? (
                    <div className="space-y-1.5 mt-1">
                      <select
                        value={segundaVoz}
                        onChange={(e) => {
                          setSegundaVoz(e.target.value)
                          if (e.target.value !== '__otro__') setSegundaVozOtro('')
                        }}
                        required
                        className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      >
                        <option value="">— Seleccionar usuario / asesor —</option>
                        {users.map((u) => {
                          const nombre = u.nombre_completo || `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.username
                          return (
                            <option key={u.id || nombre} value={nombre}>
                              {nombre} {u.role ? `(${u.role})` : ''}
                            </option>
                          )
                        })}
                        <option value="__otro__">Otro (escribir nombre)…</option>
                      </select>
                      {segundaVoz === '__otro__' && (
                        <Input
                          placeholder="Nombre de la persona que realizó la segunda voz"
                          value={segundaVozOtro}
                          onChange={(e) => setSegundaVozOtro(e.target.value)}
                          className="mt-1 bg-white"
                          autoFocus
                        />
                      )}
                    </div>
                  ) : (
                    <Input
                      placeholder="Nombre de la persona que realizó la segunda voz"
                      value={segundaVoz}
                      onChange={(e) => setSegundaVoz(e.target.value)}
                      required
                      className="mt-1 bg-white"
                    />
                  )}
                </div>
              )}

              {/* Datos obligatorios de Venta Cerrada -> Inventario & Comisiones */}
              <div className="pt-2 border-t border-emerald-200 space-y-2.5">
                <div className="text-xs font-bold text-emerald-900">
                  Lote vendido y cálculo de comisión <span className="text-red-500">*</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <Label className="text-[11px] font-semibold text-gray-700">Proyecto <span className="text-red-500">*</span></Label>
                    <Input
                      required
                      list="modal-venta-proyectos"
                      value={ventaProyecto}
                      onChange={(e) => setVentaProyecto(e.target.value)}
                      placeholder="Ej: Illary"
                      className="mt-1 bg-white h-9 text-sm"
                    />
                    <datalist id="modal-venta-proyectos">
                      {proyectosList.map(p => <option key={p.id || p.nombre} value={p.nombre || p} />)}
                    </datalist>
                  </div>
                  <div>
                    <Label className="text-[11px] font-semibold text-gray-700">Moneda</Label>
                    <select value={ventaMoneda} onChange={e => setVentaMoneda(e.target.value)} className="w-full mt-1 h-9 text-xs border rounded-md px-2 bg-white">
                      <option value="PEN">PEN (S/)</option>
                      <option value="USD">USD (US$)</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <Label className="text-[11px] font-semibold text-gray-700">Manzana</Label>
                    <Input value={ventaManzana} onChange={e => setVentaManzana(e.target.value)} placeholder="Mz." className="mt-1 bg-white h-9 text-sm" />
                  </div>
                  <div>
                    <Label className="text-[11px] font-semibold text-gray-700">Lote <span className="text-red-500">*</span></Label>
                    <Input
                      required
                      list="modal-venta-lotes"
                      value={ventaLote}
                      onChange={(e) => {
                        const val = e.target.value
                        setVentaLote(val)
                        const match = lotesProyecto.find(lt => String(lt.lote).toLowerCase() === val.trim().toLowerCase() && (!ventaManzana || String(lt.manzana || '').toLowerCase() === ventaManzana.trim().toLowerCase()))
                        if (match) {
                          if (match.manzana && !ventaManzana) setVentaManzana(match.manzana)
                          if (match.precio_lista) setVentaCostoLote(String(match.precio_lista))
                          if (match.moneda) setVentaMoneda(match.moneda)
                        }
                      }}
                      placeholder="Ej: 12"
                      className="mt-1 bg-white h-9 text-sm"
                    />
                    <datalist id="modal-venta-lotes">
                      {lotesProyecto.map(lt => (
                        <option key={lt.id} value={lt.lote}>
                          {lt.manzana ? `Mz.${lt.manzana} Lt.${lt.lote}` : `Lt.${lt.lote}`} ({lt.estado})
                        </option>
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <Label className="text-[11px] font-semibold text-gray-700">Costo lote <span className="text-red-500">*</span></Label>
                    <Input
                      required
                      type="number" step="0.01" min={1}
                      value={ventaCostoLote}
                      onChange={(e) => {
                        const c = e.target.value
                        setVentaCostoLote(c)
                        const cNum = parseFloat(c || 0)
                        if (cNum > 0 && ventaMontoInicial !== '') {
                          setVentaPctInicial(((parseFloat(ventaMontoInicial) / cNum) * 100).toFixed(2))
                        }
                      }}
                      placeholder="Ej: 45000"
                      className="mt-1 bg-white h-9 text-sm"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label className="text-[11px] font-semibold text-gray-700">Cuota inicial pagada <span className="text-red-500">*</span></Label>
                    <Input
                      required
                      type="number" step="0.01" min={0}
                      value={ventaMontoInicial}
                      onChange={(e) => {
                        const m = e.target.value
                        setVentaMontoInicial(m)
                        const cNum = parseFloat(ventaCostoLote || 0)
                        if (cNum > 0 && m !== '') {
                          setVentaPctInicial(((parseFloat(m) / cNum) * 100).toFixed(2))
                        }
                      }}
                      placeholder="Ej: 10000"
                      className="mt-1 bg-white h-9 text-sm"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px] font-semibold text-gray-700">% Inicial</Label>
                    <Input
                      type="number" step="0.01" min={0} max={100}
                      value={ventaPctInicial}
                      onChange={(e) => {
                        const pVal = e.target.value
                        setVentaPctInicial(pVal)
                        const cNum = parseFloat(ventaCostoLote || 0)
                        if (cNum > 0 && pVal !== '') {
                          setVentaMontoInicial(((cNum * parseFloat(pVal)) / 100).toFixed(2))
                        }
                      }}
                      placeholder="Ej: 20"
                      className="mt-1 bg-white h-9 text-sm"
                    />
                  </div>
                </div>
                {comisionPreview && (
                  <div className={`p-2.5 rounded-lg border text-[11px] space-y-1 ${comisionPreview.no_aplica ? 'bg-rose-50 border-rose-200 text-rose-900' : 'bg-white border-emerald-200 text-emerald-900'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        Regla: <b>{comisionPreview.regla_label}</b> (
                        {comisionPreview.no_aplica ? 'NO APLICA · 0%' : `${comisionPreview.pct_comision_aplicado}%`})
                      </span>
                      <span className={`font-bold ${comisionPreview.no_aplica ? 'text-rose-700' : (comisionPreview.es_primera_venta_mes ? 'text-amber-700' : 'text-emerald-700')}`}>
                        {comisionPreview.no_aplica
                          ? 'NO APLICA'
                          : comisionPreview.es_primera_venta_mes
                            ? `1ra venta: ${ventaMoneda === 'USD' ? 'US$' : 'S/'} 0 (regla: ${ventaMoneda === 'USD' ? 'US$' : 'S/'} ${Number(comisionPreview.comision_asesor || 0).toLocaleString()})`
                            : `Comisión: ${ventaMoneda === 'USD' ? 'US$' : 'S/'} ${Number(comisionPreview.comision_asesor || 0).toLocaleString()}`}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {comisionPreview.es_primera_venta_mes
                        ? 'Esta es la 1ra venta del asesor en el mes (no comisiona asesor; se comisiona a partir de la 2da venta).'
                        : 'Se comisiona a partir de la segunda venta del mes según cuadro vigente.'}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-start gap-2 animate-in fade-in">
              <AlertCircle size={14} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-gray-100">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isSubmitting}
              className="gap-1.5"
              style={{
                backgroundColor: targetEstado.color_hex || '#4f46e5',
                borderColor: targetEstado.color_hex || '#4f46e5',
              }}
            >
              {isSubmitting ? (
                'Guardando…'
              ) : (
                <>
                  <CheckCircle2 size={14} />
                  Confirmar estado
                </>
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
