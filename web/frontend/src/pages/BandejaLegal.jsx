import { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { Scale, CheckCircle, AlertTriangle, FileText, Eye, RefreshCw, ExternalLink, Download, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import useAuthStore from '@/store/authStore'
import { hasPermission } from '@/lib/permissions'
import api from '@/lib/api'
import { openAuthenticatedFile } from '@/lib/authFileViewer'

const BADGES = {
  en_revision: 'bg-amber-100 text-amber-800 border-amber-200',
  observado: 'bg-rose-100 text-rose-800 border-rose-200',
  aprobado: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  sin_enviar: 'bg-slate-100 text-slate-700 border-slate-200',
}

export default function BandejaLegal() {
  const { user } = useAuthStore()
  const canReview = user?.role === 'admin' || hasPermission(user, 'legal.review')

  const [items, setItems] = useState([])
  const [resumen, setResumen] = useState({})
  const [loading, setLoading] = useState(true)
  const [estado, setEstado] = useState('')
  const [search, setSearch] = useState('')
  const [selectedLead, setSelectedLead] = useState(null)
  const [leadDocs, setLeadDocs] = useState(null)
  const [obsText, setObsText] = useState('')
  const [msg, setMsg] = useState('')
  const [uploadingContrato, setUploadingContrato] = useState(false)
  const [downloadingZip, setDownloadingZip] = useState(false)

  const loadList = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.get('/api/documentos-legal/bandeja', {
        params: {
          estado: estado || undefined,
          search: search.trim() || undefined,
        },
      })
      setItems(res.data?.items || [])
      setResumen(res.data?.resumen || {})
    } finally {
      setLoading(false)
    }
  }, [estado, search])

  useEffect(() => {
    loadList()
  }, [loadList])

  const openLeadDocs = async (leadId) => {
    setSelectedLead(leadId)
    setObsText('')
    const res = await api.get(`/api/documentos-legal/lead/${leadId}`)
    setLeadDocs(res.data)
  }

  const handleResolver = async (nuevoEstado) => {
    if (!selectedLead) return
    setMsg('')
    try {
      await api.post(`/api/documentos-legal/bandeja/${selectedLead}/resolver`, {
        estado: nuevoEstado,
        observaciones: obsText || null,
      })
      setMsg(`Expediente #${selectedLead} marcado como ${nuevoEstado.toUpperCase()}.`)
      setSelectedLead(null)
      setLeadDocs(null)
      loadList()
    } catch (err) {
      setMsg(err?.response?.data?.detail || 'Error procesando expediente')
    }
  }

  const handleSyncInnosoft = async (leadId) => {
    try {
      const res = await api.post(`/api/integraciones-erp/innosoft/sync-lead/${leadId}`)
      setMsg(res.data?.message || 'Sincronización registrada')
    } catch (err) {
      setMsg(err?.response?.data?.detail || 'No se pudo enviar a Innosoft')
    }
  }

  const handleUploadContratoDefinitivo = async (file) => {
    if (!file || !selectedLead) return
    setUploadingContrato(true)
    setMsg('')
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await api.post(`/api/documentos-legal/bandeja/${selectedLead}/subir-contrato-definitivo`, fd)
      setMsg(res.data?.message || 'Contrato definitivo cargado al expediente.')
      await openLeadDocs(selectedLead)
      loadList()
    } catch (err) {
      setMsg(err?.response?.data?.detail || 'No se pudo subir el contrato definitivo')
    } finally {
      setUploadingContrato(false)
    }
  }

  const handleDownloadBackupZip = async () => {
    setDownloadingZip(true)
    try {
      const res = await api.get('/api/documentos-legal/respaldo-zip', { responseType: 'blob' })
      const url = window.URL.createObjectURL(new Blob([res.data]))
      const link = document.createElement('a')
      link.href = url
      link.setAttribute('download', `respaldo_documental_${new Date().toISOString().slice(0, 10)}.zip`)
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
    } catch (err) {
      setMsg(err?.response?.data?.detail || 'No se pudo generar el respaldo ZIP')
    } finally {
      setDownloadingZip(false)
    }
  }

  return (
    <div className="p-3 sm:p-6 max-w-[1600px] mx-auto space-y-5">
      <div className="bg-white dark:bg-[#121a29] p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
            <Scale size={22} />
          </span>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              Bandeja Legal — Validación de Expedientes y Contratos
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Centraliza los 6 documentos obligatorios (Ficha cliente, Ficha UIF, DNI, Cotización, Recibo de servicios y Contrato) eliminando envíos por WhatsApp.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleDownloadBackupZip} disabled={downloadingZip}>
            <Download size={14} className="mr-1.5" /> {downloadingZip ? 'Generando ZIP...' : 'Respaldo Carpetas (.ZIP)'}
          </Button>
          <Button variant="outline" size="sm" onClick={loadList}>
            <RefreshCw size={14} className="mr-1.5" /> Actualizar
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { k: 'total', label: 'Expedientes Activos', cls: 'text-slate-700' },
          { k: 'en_revision', label: 'En Revisión Legal', cls: 'text-amber-600' },
          { k: 'observado', label: 'Observados', cls: 'text-rose-600' },
          { k: 'aprobado', label: 'Aprobados / Contrato Listo', cls: 'text-emerald-600' },
        ].map(k => (
          <div key={k.k} className="bg-white dark:bg-[#121a29] p-4 rounded-xl border border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500">{k.label}</p>
            <p className={`text-2xl font-bold mt-1 ${k.cls}`}>{resumen[k.k] || 0}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-3 bg-white dark:bg-[#121a29] p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
        <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar cliente o DNI..." className="max-w-xs h-9 text-sm" />
        <select value={estado} onChange={e => setEstado(e.target.value)} className="h-9 text-sm border rounded-md px-3 bg-white dark:bg-slate-900">
          <option value="">Todos los expedientes</option>
          <option value="en_revision">En Revisión Legal</option>
          <option value="observado">Observados</option>
          <option value="aprobado">Aprobados</option>
        </select>
      </div>

      {msg && <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-sm">{msg}</div>}

      <div className="bg-white dark:bg-[#121a29] rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 dark:bg-slate-900/70 text-xs uppercase text-slate-500 border-b">
            <tr>
              <th className="px-4 py-3">Cliente</th>
              <th className="px-4 py-3">DNI</th>
              <th className="px-4 py-3">Asesor</th>
              <th className="px-4 py-3">Docs Separación</th>
              <th className="px-4 py-3">Docs Venta Legal</th>
              <th className="px-4 py-3">Estado Legal</th>
              <th className="px-4 py-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">Cargando expedientes...</td></tr>
            ) : items.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No hay expedientes pendientes.</td></tr>
            ) : items.map(it => (
              <tr key={it.lead_id} className="hover:bg-slate-50/60">
                <td className="px-4 py-3">
                  <Link to={`/leads/${it.lead_id}`} className="font-semibold text-indigo-700 hover:underline flex items-center gap-1">
                    {it.cliente_nombre || `Lead #${it.lead_id}`}
                    <ExternalLink size={12} />
                  </Link>
                  <div className="text-xs text-slate-400">{it.estado_crm}</div>
                </td>
                <td className="px-4 py-3 text-xs font-mono">{it.cliente_dni || '—'}</td>
                <td className="px-4 py-3 text-xs">{it.asesor_nombre || '—'}</td>
                <td className="px-4 py-3 text-xs font-semibold">{Math.min(it.docs_sep_count, 3)} / 3</td>
                <td className="px-4 py-3 text-xs font-semibold">{Math.min(it.docs_venta_count, 6)} / 6</td>
                <td className="px-4 py-3">
                  <span className={`px-2 py-0.5 text-xs font-semibold rounded-full border ${BADGES[it.legal_estado] || BADGES.sin_enviar}`}>
                    {(it.legal_estado || 'sin_enviar').replace('_', ' ').toUpperCase()}
                  </span>
                  {it.contrato_definitivo_codigo && (
                    <div className="text-[10px] font-mono text-emerald-700 mt-0.5">{it.contrato_definitivo_codigo}</div>
                  )}
                </td>
                <td className="px-4 py-3 text-right space-x-2">
                  <Button size="sm" variant="outline" onClick={() => openLeadDocs(it.lead_id)}>
                    <Eye size={13} className="mr-1" /> Revisar Docs
                  </Button>
                  {user?.role === 'admin' && it.legal_estado === 'aprobado' && (
                    <Button size="sm" variant="outline" onClick={() => handleSyncInnosoft(it.lead_id)}>
                      Sync Innosoft
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Modal Revisión Legal */}
      {selectedLead && leadDocs && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#121a29] rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-5 space-y-4 shadow-xl border">
            <div className="flex justify-between items-center border-b pb-2">
              <h2 className="font-bold text-base">Expediente Legal · Lead #{selectedLead}</h2>
              <Button size="sm" variant="ghost" onClick={() => setSelectedLead(null)}>Cerrar</Button>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase text-slate-500">Checklist Separación (3 Documentos)</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {leadDocs.checklist_separacion?.items?.map(req => (
                  <div key={`sep-${req.code}`} className={`p-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${req.completado ? 'bg-emerald-50 border-emerald-200' : 'bg-slate-50 border-slate-200'}`}>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {req.completado ? <CheckCircle size={13} className="text-emerald-600 shrink-0" /> : <AlertTriangle size={13} className="text-amber-500 shrink-0" />}
                        <span className="font-medium truncate">{req.label}</span>
                      </div>
                      {req.documento?.codigo_correlativo && (
                        <div className="text-[10px] font-mono text-slate-500 mt-0.5">{req.documento.codigo_correlativo}</div>
                      )}
                    </div>
                    {req.documento && (
                      <button
                        type="button"
                        onClick={() => openAuthenticatedFile(`/api/documentos-legal/archivo/${req.documento.id}`, { filename: req.documento.nombre_archivo }).catch(err => setMsg(err?.response?.data?.detail || 'No se pudo abrir el documento'))}
                        className="text-indigo-700 font-semibold hover:underline flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <FileText size={12} /> Ver
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase text-slate-500">Checklist Venta / Contrato (6 Documentos)</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {leadDocs.checklist_venta?.items?.map(req => (
                  <div key={req.code} className={`p-2.5 rounded-lg border text-xs flex items-center justify-between ${req.completado ? 'bg-emerald-50 border-emerald-200' : 'bg-slate-50 border-slate-200'}`}>
                    <div className="flex items-center gap-2">
                      {req.completado ? <CheckCircle size={14} className="text-emerald-600" /> : <AlertTriangle size={14} className="text-amber-500" />}
                      <span className="font-medium">{req.label}</span>
                    </div>
                    {req.documento && (
                      <button
                        type="button"
                        onClick={() => openAuthenticatedFile(`/api/documentos-legal/archivo/${req.documento.id}`, { filename: req.documento.nombre_archivo }).catch(err => setMsg(err?.response?.data?.detail || 'No se pudo abrir el documento'))}
                        className="text-indigo-700 font-semibold hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <FileText size={12} /> Ver
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {leadDocs.contrato_definitivo && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3">
                <div className="text-xs">
                  <div className="font-bold text-emerald-900">Contrato Definitivo Emitido</div>
                  <div className="text-emerald-700 font-mono">{leadDocs.contrato_definitivo.codigo_correlativo || ''} · {leadDocs.contrato_definitivo.nombre_archivo}</div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openAuthenticatedFile(`/api/documentos-legal/archivo/${leadDocs.contrato_definitivo.id}`, { filename: leadDocs.contrato_definitivo.nombre_archivo })}
                >
                  <Download size={13} className="mr-1" /> Descargar
                </Button>
              </div>
            )}

            {canReview && (
              <div className="border-t pt-3 space-y-3">
                <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="text-xs">
                    <div className="font-bold text-indigo-950">Cargar Contrato Definitivo (Sebastián / Legal)</div>
                    <div className="text-indigo-700">Sube el contrato validado para que el asesor lo descargue e imprima desde el lead.</div>
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer shrink-0">
                    <Upload size={13} />
                    <span>{uploadingContrato ? 'Subiendo...' : (leadDocs.contrato_definitivo ? 'Reemplazar Contrato' : 'Subir Contrato Definitivo')}</span>
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx,.png,.jpg"
                      className="hidden"
                      onChange={e => handleUploadContratoDefinitivo(e.target.files?.[0])}
                    />
                  </label>
                </div>

                <label className="text-xs font-semibold block">Observaciones / Comentarios de Legal (Sebastián)</label>
                <textarea
                  value={obsText}
                  onChange={e => setObsText(e.target.value)}
                  rows={2}
                  placeholder="Indica si falta algún dato o motivo de observación..."
                  className="w-full text-sm border rounded-md p-2"
                />
                <div className="flex justify-end gap-2">
                  <Button variant="destructive" size="sm" onClick={() => handleResolver('observado')}>
                    Observar Expediente
                  </Button>
                  <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => handleResolver('aprobado')}>
                    Aprobar y Emitir Contrato
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
