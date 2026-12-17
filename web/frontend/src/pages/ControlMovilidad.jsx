import { useState, useEffect, useCallback } from 'react'
import { Car, Plus, RefreshCw, Download, CheckCircle, Truck, Clock, XCircle, MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import useAuthStore from '@/store/authStore'
import useCopyProtection from '@/hooks/useCopyProtection'
import { hasPermission } from '@/lib/permissions'
import { limaLocalToIso, isoToLimaLocalInput, formatLimaDateParts } from '@/lib/utils'
import api from '@/lib/api'

const ESTADOS = [
  { id: 'pendiente_supervisor', label: 'Pendiente Supervisor', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  { id: 'pendiente', label: 'Pendiente (Legacy)', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  { id: 'aprobada_supervisor', label: 'Aprob. Sup. · Pend. Jefatura', cls: 'bg-violet-100 text-violet-800 border-violet-200' },
  { id: 'aprobada', label: 'Aprobada · Visita Oficial', cls: 'bg-blue-100 text-blue-800 border-blue-200' },
  { id: 'en_ruta', label: 'En Ruta', cls: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
  { id: 'completada', label: 'Completada', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  { id: 'rechazada', label: 'Rechazada', cls: 'bg-rose-100 text-rose-800 border-rose-200' },
  { id: 'cancelada', label: 'Cancelada', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
]

export default function ControlMovilidad() {
  const { user } = useAuthStore()
  useCopyProtection(user?.role === 'asesor', 'control_movilidad')
  const isSupervisorApprover = user?.role === 'admin' || user?.role === 'supervisor' || hasPermission(user, 'movilidad.manage')
  const roleNameNorm = String(user?.role_name || user?.role || '').toLowerCase()
  const isJefaturaApprover = (
    user?.role === 'admin'
    || hasPermission(user, '_all')
    || hasPermission(user, 'movilidad.manage')
    || ['administracion', 'movilidad', 'operaciones', 'jefatura'].includes(roleNameNorm)
  )
  const isManager = isSupervisorApprover || isJefaturaApprover
  const canExport = user?.role !== 'asesor' && (user?.role === 'admin' || user?.role === 'supervisor' || hasPermission(user, 'reportes.export'))

  const [items, setItems] = useState([])
  const [resumen, setResumen] = useState({})
  const [loading, setLoading] = useState(true)
  const [estadoFilter, setEstadoFilter] = useState('')
  const [proyectoFilter, setProyectoFilter] = useState('')
  const [search, setSearch] = useState('')
  const [proyectos, setProyectos] = useState([])
  const [showModal, setShowModal] = useState(false)
  const [editingItem, setEditingItem] = useState(null)
  const [assignModalItem, setAssignModalItem] = useState(null)
  const [assignForm, setAssignForm] = useState({ tipo_unidad: 'Automovil', chofer_asignado: '', placa: '', observaciones: '' })
  const [actionBusyId, setActionBusyId] = useState(null)
  const [error, setError] = useState('')
  const [okMsg, setOkMsg] = useState('')

  const [form, setForm] = useState({
    proyecto: '',
    fecha_visita: '',
    punto_recojo: '',
    referencia_recojo: '',
    num_acompanantes: 1,
    quienes_van: '',
    cliente_nombre: '',
    cliente_telefono: '',
    cliente_dni: '',
    tipo_unidad: 'Automovil',
    observaciones: '',
  })

  const [editForm, setEditForm] = useState({
    estado: 'aprobada',
    tipo_unidad: 'Automovil',
    chofer_asignado: '',
    placa: '',
    observaciones: '',
  })

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const params = {}
      if (estadoFilter) params.estado = estadoFilter
      if (proyectoFilter) params.proyecto = proyectoFilter
      if (search.trim()) params.search = search.trim()
      const res = await api.get('/api/movilidad', { params })
      setItems(res.data?.items || [])
      setResumen(res.data?.resumen || {})
    } catch (e) {
      setError(e?.response?.data?.detail || 'Error cargando solicitudes de movilidad')
    } finally {
      setLoading(false)
    }
  }, [estadoFilter, proyectoFilter, search])

  useEffect(() => {
    loadData()
  }, [loadData])

  useEffect(() => {
    api.get('/api/proyectos').then(r => {
      if (Array.isArray(r.data)) setProyectos(r.data)
    }).catch(() => {})
  }, [])

  const handleCreate = async (e) => {
    e.preventDefault()
    setError('')
    const fechaNorm = limaLocalToIso(form.fecha_visita)
    if (!fechaNorm || new Date(fechaNorm).getTime() < Date.now() - 5 * 60 * 1000) {
      setError('No puedes registrar una solicitud de movilidad con fecha pasada.')
      return
    }
    try {
      await api.post('/api/movilidad', { ...form, fecha_visita: fechaNorm })
      setShowModal(false)
      setForm({
        proyecto: '',
        fecha_visita: '',
        punto_recojo: '',
        referencia_recojo: '',
        num_acompanantes: 1,
        quienes_van: '',
        cliente_nombre: '',
        cliente_telefono: '',
        cliente_dni: '',
        tipo_unidad: 'Automovil',
        observaciones: '',
      })
      setOkMsg('Solicitud enviada a Supervisor para aprobación inicial.')
      loadData()
    } catch (err) {
      setError(err?.response?.data?.detail || 'No se pudo registrar la solicitud')
    }
  }

  const handleAprobarSupervisor = async (it) => {
    setError('')
    setOkMsg('')
    setActionBusyId(it.id)
    try {
      const res = await api.post(`/api/movilidad/${it.id}/aprobar-supervisor`, {})
      setOkMsg(res.data?.message || 'Aprobado por Supervisor y derivado a Jefatura.')
      loadData()
    } catch (err) {
      setError(err?.response?.data?.detail || 'No se pudo aprobar la solicitud')
    } finally {
      setActionBusyId(null)
    }
  }

  const handleAprobarJefatura = async (e) => {
    e.preventDefault()
    if (!assignModalItem) return
    setError('')
    setOkMsg('')
    setActionBusyId(assignModalItem.id)
    try {
      const res = await api.post(`/api/movilidad/${assignModalItem.id}/aprobar-movilidad`, assignForm)
      setOkMsg(res.data?.message || 'Unidad asignada y visita a proyecto registrada.')
      setAssignModalItem(null)
      loadData()
    } catch (err) {
      setError(err?.response?.data?.detail || 'No se pudo aprobar y asignar unidad')
    } finally {
      setActionBusyId(null)
    }
  }

  const handleRechazar = async (it) => {
    const motivo = window.prompt('Motivo del rechazo / observación:', 'Sin disponibilidad de unidad en ese horario')
    if (motivo === null) return
    setError('')
    setOkMsg('')
    setActionBusyId(it.id)
    try {
      await api.post(`/api/movilidad/${it.id}/rechazar`, { motivo })
      setOkMsg(`Solicitud #${it.id} rechazada.`)
      loadData()
    } catch (err) {
      setError(err?.response?.data?.detail || 'No se pudo rechazar')
    } finally {
      setActionBusyId(null)
    }
  }

  const handleUpdateUnit = async (e) => {
    e.preventDefault()
    if (!editingItem) return
    try {
      await api.patch(`/api/movilidad/${editingItem.id}`, editForm)
      setEditingItem(null)
      loadData()
    } catch (err) {
      setError(err?.response?.data?.detail || 'Error actualizando solicitud')
    }
  }

  const handleExport = async () => {
    const res = await api.get('/api/movilidad/export', {
      params: { estado: estadoFilter || undefined, proyecto: proyectoFilter || undefined },
      responseType: 'blob',
    })
    const url = window.URL.createObjectURL(new Blob([res.data]))
    const a = document.createElement('a')
    a.href = url
    a.download = `control_movilidad_${new Date().toISOString().slice(0, 10)}.xlsx`
    a.click()
  }

  return (
    <div className="p-3 sm:p-6 max-w-[1600px] mx-auto space-y-5">
      <div className="bg-white dark:bg-[#121a29] p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="p-2.5 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200">
            <Car size={22} />
          </span>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              Control de Movilidad — Formato Visitas a Proyecto
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Registro centralizado de recojo de clientes para visitas a proyectos (reemplaza el formato externo de movilidad).
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={loadData}>
            <RefreshCw size={14} className="mr-1.5" /> Actualizar
          </Button>
          {canExport && (
            <Button variant="outline" size="sm" onClick={handleExport}>
              <Download size={14} className="mr-1.5" /> Exportar Excel
            </Button>
          )}
          <Button size="sm" onClick={() => setShowModal(true)}>
            <Plus size={14} className="mr-1.5" /> Nueva Solicitud
          </Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        {[
          { k: 'total', label: 'Total Solicitudes', icon: Car, cls: 'text-slate-700 bg-slate-50' },
          { k: 'pendiente_supervisor', label: 'Pend. Supervisor', icon: Clock, cls: 'text-amber-700 bg-amber-50' },
          { k: 'aprobada_supervisor', label: 'Pend. Jefatura (Unidad)', icon: Clock, cls: 'text-violet-700 bg-violet-50' },
          { k: 'aprobada', label: 'Aprobadas', icon: CheckCircle, cls: 'text-blue-700 bg-blue-50' },
          { k: 'en_ruta', label: 'En Ruta', icon: Truck, cls: 'text-indigo-700 bg-indigo-50' },
          { k: 'completada', label: 'Completadas', icon: CheckCircle, cls: 'text-emerald-700 bg-emerald-50' },
        ].map((kpi) => {
          const Icon = kpi.icon
          return (
            <div key={kpi.k} className="bg-white dark:bg-[#121a29] p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500 font-medium">{kpi.label}</p>
                <p className="text-2xl font-bold mt-0.5">{resumen[kpi.k] || 0}</p>
              </div>
              <span className={`p-2 rounded-lg ${kpi.cls}`}><Icon size={18} /></span>
            </div>
          )
        })}
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap gap-3 items-center bg-white dark:bg-[#121a29] p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
        <Input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Buscar por cliente, punto de recojo o chofer..."
          className="max-w-xs h-9 text-sm"
        />
        <select
          value={proyectoFilter}
          onChange={e => setProyectoFilter(e.target.value)}
          className="h-9 text-sm border border-slate-200 rounded-md px-3 bg-white dark:bg-slate-900 font-medium"
        >
          <option value="">Todos los proyectos</option>
          {Array.from(new Set([
            ...proyectos.map(p => p.nombre || p),
            ...items.map(i => i.proyecto).filter(Boolean),
          ])).sort().map(pName => (
            <option key={pName} value={pName}>{pName}</option>
          ))}
        </select>
        <select
          value={estadoFilter}
          onChange={e => setEstadoFilter(e.target.value)}
          className="h-9 text-sm border border-slate-200 rounded-md px-3 bg-white dark:bg-slate-900"
        >
          <option value="">Todos los estados</option>
          {ESTADOS.map(es => <option key={es.id} value={es.id}>{es.label}</option>)}
        </select>
        {(proyectoFilter || estadoFilter || search) && (
          <Button size="sm" variant="ghost" onClick={() => { setProyectoFilter(''); setEstadoFilter(''); setSearch('') }}>
            Limpiar filtros
          </Button>
        )}
      </div>

      {okMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">{okMsg}</div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>
      )}

      {/* Tabla */}
      <div className="bg-white dark:bg-[#121a29] rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 dark:bg-slate-900/70 text-xs uppercase text-slate-500 border-b">
            <tr>
              <th className="px-4 py-3">Fecha Visita</th>
              <th className="px-4 py-3">Proyecto</th>
              <th className="px-4 py-3">Cliente / Acomp.</th>
              <th className="px-4 py-3">Punto de Recojo</th>
              <th className="px-4 py-3">Asesor</th>
              <th className="px-4 py-3">Unidad / Chofer</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">Cargando...</td></tr>
            ) : items.length === 0 ? (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">No hay solicitudes de movilidad registradas.</td></tr>
            ) : items.map(it => {
              const estObj = ESTADOS.find(e => e.id === it.estado) || ESTADOS[0]
              return (
                <tr key={it.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3 whitespace-nowrap font-medium">
                    {(() => {
                      const p = formatLimaDateParts(it.fecha_visita)
                      return p ? `${p.date} ${p.time}` : '—'
                    })()}
                  </td>
                  <td className="px-4 py-3 font-semibold text-indigo-700">{it.proyecto}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{it.cliente_nombre}</div>
                    <div className="text-xs text-slate-500">
                      {it.cliente_telefono || '—'} · Acomp: {it.num_acompanantes}
                    </div>
                    {it.quienes_van && <div className="text-[11px] text-indigo-700 mt-0.5">Asisten: {it.quienes_van}</div>}
                  </td>
                  <td className="px-4 py-3 max-w-xs">
                    <div className="flex items-start gap-1 text-xs">
                      <MapPin size={13} className="mt-0.5 text-rose-500 shrink-0" />
                      <span>{it.punto_recojo}</span>
                    </div>
                    {it.referencia_recojo && <div className="text-[11px] text-slate-400 ml-4">Ref: {it.referencia_recojo}</div>}
                  </td>
                  <td className="px-4 py-3 text-xs">{it.asesor_nombre || '—'}</td>
                  <td className="px-4 py-3 text-xs">
                    <div>{it.tipo_unidad || '—'}</div>
                    {it.chofer_asignado && <div className="text-slate-500">{it.chofer_asignado} ({it.placa || 'S/P'})</div>}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 text-xs font-semibold rounded-full border ${estObj.cls}`}>
                      {estObj.label}
                    </span>
                    {it.aprobado_supervisor_nombre && (
                      <div className="text-[10px] text-slate-400 mt-1">Sup: {it.aprobado_supervisor_nombre}</div>
                    )}
                    {it.aprobado_movilidad_nombre && (
                      <div className="text-[10px] text-emerald-600">Unidad: {it.aprobado_movilidad_nombre}</div>
                    )}
                    {it.motivo_rechazo && (
                      <div className="text-[10px] text-rose-600">Motivo: {it.motivo_rechazo}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                    {isSupervisorApprover && (it.estado === 'pendiente' || it.estado === 'pendiente_supervisor') && (
                      <Button
                        size="sm"
                        className="bg-violet-600 hover:bg-violet-700 text-white"
                        disabled={actionBusyId === it.id}
                        onClick={() => handleAprobarSupervisor(it)}
                      >
                        Aprobar (Sup.)
                      </Button>
                    )}
                    {isJefaturaApprover && (it.estado === 'aprobada_supervisor' || it.estado === 'pendiente_supervisor' || it.estado === 'pendiente') && (
                      <Button
                        size="sm"
                        className="bg-emerald-600 hover:bg-emerald-700 text-white"
                        disabled={actionBusyId === it.id}
                        onClick={() => {
                          setAssignModalItem(it)
                          setAssignForm({
                            tipo_unidad: it.tipo_unidad || 'Automovil',
                            chofer_asignado: it.chofer_asignado || '',
                            placa: it.placa || '',
                            observaciones: '',
                          })
                        }}
                      >
                        Asignar Chofer / Aprobar
                      </Button>
                    )}
                    {isManager && ['pendiente', 'pendiente_supervisor', 'aprobada_supervisor'].includes(it.estado) && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-rose-600 border-rose-200 hover:bg-rose-50"
                        disabled={actionBusyId === it.id}
                        onClick={() => handleRechazar(it)}
                      >
                        Rechazar
                      </Button>
                    )}
                    {isManager && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditingItem(it)
                          setEditForm({
                            estado: it.estado,
                            tipo_unidad: it.tipo_unidad || 'Automovil',
                            chofer_asignado: it.chofer_asignado || '',
                            placa: it.placa || '',
                            observaciones: it.observaciones || '',
                          })
                        }}
                      >
                        Gestionar
                      </Button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Modal Crear Solicitud */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white dark:bg-[#121a29] rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-4 sm:p-5 space-y-3 shadow-xl border">
            <div className="flex justify-between items-center border-b pb-2">
              <h2 className="font-bold text-base">Solicitar Movilidad (Formato Visita a Proyecto)</h2>
              <button type="button" onClick={() => setShowModal(false)}><XCircle size={18} className="text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="mov-new-proyecto" className="text-xs font-semibold">Proyecto *</label>
                <input
                  id="mov-new-proyecto"
                  name="proyecto"
                  required
                  list="proy-mov-list"
                  value={form.proyecto}
                  onChange={e => setForm(p => ({ ...p, proyecto: e.target.value }))}
                  placeholder="Ej: Puerto Palmeras"
                  className="w-full mt-1 text-sm border rounded-md px-2.5 py-1.5"
                />
                <datalist id="proy-mov-list">
                  {proyectos.map(p => <option key={p.id || p.nombre} value={p.nombre} />)}
                </datalist>
              </div>
              <div>
                <label htmlFor="mov-new-fecha" className="text-xs font-semibold">Fecha y hora de visita *</label>
                <input
                  id="mov-new-fecha"
                  name="fecha_visita"
                  required
                  type="datetime-local"
                  min={isoToLimaLocalInput(new Date().toISOString())}
                  value={form.fecha_visita}
                  onChange={e => setForm(p => ({ ...p, fecha_visita: e.target.value }))}
                  className="w-full mt-1 text-sm border rounded-md px-2.5 py-1.5"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold">Nombre Cliente *</label>
                <Input required value={form.cliente_nombre} onChange={e => setForm(p => ({ ...p, cliente_nombre: e.target.value }))} className="mt-1 h-9" />
              </div>
              <div>
                <label className="text-xs font-semibold">Teléfono</label>
                <Input value={form.cliente_telefono} onChange={e => setForm(p => ({ ...p, cliente_telefono: e.target.value }))} className="mt-1 h-9" />
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold">Punto de Recojo *</label>
              <Input required value={form.punto_recojo} onChange={e => setForm(p => ({ ...p, punto_recojo: e.target.value }))} placeholder="Dirección exacta o punto de encuentro" className="mt-1 h-9" />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="text-xs font-semibold">Referencia</label>
                <Input value={form.referencia_recojo} onChange={e => setForm(p => ({ ...p, referencia_recojo: e.target.value }))} className="mt-1 h-9" />
              </div>
              <div>
                <label className="text-xs font-semibold">Acompañantes</label>
                <Input type="number" min={0} max={20} value={form.num_acompanantes} onChange={e => setForm(p => ({ ...p, num_acompanantes: parseInt(e.target.value || '0', 10) }))} className="mt-1 h-9" />
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold">¿Quiénes van? *</label>
              <Input required value={form.quienes_van} onChange={e => setForm(p => ({ ...p, quienes_van: e.target.value }))} placeholder="Ej: Asesor + Cliente + 1 acompañante" className="mt-1 h-9" />
            </div>
            <div>
              <label className="text-xs font-semibold">Observaciones</label>
              <textarea value={form.observaciones} onChange={e => setForm(p => ({ ...p, observaciones: e.target.value }))} rows={2} className="w-full mt-1 text-sm border rounded-md p-2" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowModal(false)}>Cancelar</Button>
              <Button type="submit">Registrar Solicitud</Button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Nivel 2 (Jefatura / Movilidad): Asignar Chofer / Placa y Aprobar Oficialmente */}
      {assignModalItem && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleAprobarJefatura} className="bg-white dark:bg-[#121a29] rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl border">
            <h2 className="font-bold text-base border-b pb-2">
              Aprobar Movilidad y Asignar Unidad #{assignModalItem.id}
            </h2>
            <div className="text-xs bg-slate-50 dark:bg-slate-900 p-3 rounded-lg space-y-1">
              <div><b>Proyecto:</b> {assignModalItem.proyecto}</div>
              <div><b>Cliente:</b> {assignModalItem.cliente_nombre} · <b>Asesor:</b> {assignModalItem.asesor_nombre}</div>
              <div><b>Recojo:</b> {assignModalItem.punto_recojo}</div>
              {assignModalItem.quienes_van && <div><b>Quiénes van:</b> {assignModalItem.quienes_van}</div>}
            </div>
            <div>
              <label className="text-xs font-semibold">Tipo de Unidad</label>
              <select
                value={assignForm.tipo_unidad}
                onChange={e => setAssignForm(p => ({ ...p, tipo_unidad: e.target.value }))}
                className="w-full mt-1 text-sm border rounded-md px-2.5 py-2 bg-white dark:bg-slate-900"
              >
                <option value="Automovil">Automóvil</option>
                <option value="Camioneta SUV">Camioneta SUV</option>
                <option value="Van / Minivan">Van / Minivan</option>
                <option value="Movilidad propia">Movilidad propia</option>
              </select>
            </div>
            {assignForm.tipo_unidad !== 'Movilidad propia' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold">Chofer Asignado *</label>
                  <Input
                    required
                    value={assignForm.chofer_asignado}
                    onChange={e => setAssignForm(p => ({ ...p, chofer_asignado: e.target.value }))}
                    placeholder="Nombre del chofer"
                    className="mt-1 h-9"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold">Placa del Vehículo *</label>
                  <Input
                    required
                    value={assignForm.placa}
                    onChange={e => setAssignForm(p => ({ ...p, placa: e.target.value.toUpperCase() }))}
                    placeholder="Ej: V9A-123"
                    className="mt-1 h-9 uppercase"
                  />
                </div>
              </div>
            )}
            <div>
              <label htmlFor="mov-assign-obs" className="text-xs font-semibold">Observaciones de Jefatura / Movilidad</label>
              <textarea
                id="mov-assign-obs"
                name="observaciones"
                value={assignForm.observaciones}
                onChange={e => setAssignForm(p => ({ ...p, observaciones: e.target.value }))}
                rows={2}
                placeholder="Indicaciones de salida o punto de encuentro..."
                className="w-full mt-1 text-sm border rounded-md p-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setAssignModalItem(null)}>Cancelar</Button>
              <Button type="submit" disabled={actionBusyId === assignModalItem.id} className="bg-emerald-600 hover:bg-emerald-700 text-white">
                {actionBusyId === assignModalItem.id ? 'Aprobando...' : 'Aprobar y Registrar Visita'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Gestionar Unidad / Chofer */}
      {editingItem && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleUpdateUnit} className="bg-white dark:bg-[#121a29] rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-4 sm:p-5 space-y-3 shadow-xl border">
            <h2 className="font-bold text-base border-b pb-2">Gestionar Movilidad #{editingItem.id}</h2>
            <div>
              <label className="text-xs font-semibold">Estado</label>
              <select value={editForm.estado} onChange={e => setEditForm(p => ({ ...p, estado: e.target.value }))} className="w-full mt-1 text-sm border rounded-md px-2.5 py-2">
                {ESTADOS.map(es => <option key={es.id} value={es.id}>{es.label}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold">Tipo Unidad</label>
                <select value={editForm.tipo_unidad} onChange={e => setEditForm(p => ({ ...p, tipo_unidad: e.target.value }))} className="w-full mt-1 text-sm border rounded-md px-2.5 py-2">
                  <option value="Automovil">Automóvil</option>
                  <option value="Camioneta SUV">Camioneta SUV</option>
                  <option value="Van / Minivan">Van / Minivan</option>
                  <option value="Movilidad propia">Movilidad propia</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold">Placa</label>
                <Input value={editForm.placa} onChange={e => setEditForm(p => ({ ...p, placa: e.target.value }))} className="mt-1 h-9" />
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold">Chofer Asignado</label>
              <Input value={editForm.chofer_asignado} onChange={e => setEditForm(p => ({ ...p, chofer_asignado: e.target.value }))} className="mt-1 h-9" />
            </div>
            <div>
              <label className="text-xs font-semibold">Observaciones</label>
              <textarea value={editForm.observaciones} onChange={e => setEditForm(p => ({ ...p, observaciones: e.target.value }))} rows={2} className="w-full mt-1 text-sm border rounded-md p-2" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setEditingItem(null)}>Cancelar</Button>
              <Button type="submit">Guardar Cambios</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
