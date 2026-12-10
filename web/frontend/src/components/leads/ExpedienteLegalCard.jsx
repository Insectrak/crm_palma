import { useState, useEffect, useCallback } from 'react'
import { FileCheck2, Upload, Trash2, Send, CheckCircle2, AlertCircle, FileText, Calculator, Printer } from 'lucide-react'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import api from '@/lib/api'
import { openAuthenticatedFile } from '@/lib/authFileViewer'

export default function ExpedienteLegalCard({ lead, onRefresh }) {
  const leadId = lead?.id
  const [data, setData] = useState(null)
  const [cotizaciones, setCotizaciones] = useState([])
  const [activeChecklist, setActiveChecklist] = useState('separacion')
  const [uploadingCode, setUploadingCode] = useState(null)
  const [firmadoCliente, setFirmadoCliente] = useState(false)
  const [showCotizador, setShowCotizador] = useState(false)
  const [msg, setMsg] = useState('')
  const [errMsg, setErrMsg] = useState('')

  const [cotForm, setCotForm] = useState({
    proyecto: lead?.ficha_tecnica?.proyecto_interes || lead?.proyecto || '',
    manzana: '',
    lote: '',
    area_m2: '',
    moneda: 'PEN',
    precio_lista: '',
    descuento: 0,
    cuota_inicial: '',
    plazo_meses: 24,
    tasa_interes_anual: 0,
  })

  const loadAll = useCallback(async () => {
    if (!leadId) return
    try {
      const [dRes, cRes] = await Promise.all([
        api.get(`/api/documentos-legal/lead/${leadId}`),
        api.get('/api/lotes-inventario/cotizaciones', { params: { lead_id: leadId } }),
      ])
      setData(dRes.data)
      setCotizaciones(cRes.data?.items || [])
    } catch {
      // silencioso
    }
  }, [leadId])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const handleUpload = async (etapa, tipoDoc, requiresSig, file) => {
    if (!file) return
    setErrMsg('')
    setMsg('')
    if (requiresSig && !firmadoCliente) {
      setErrMsg('Marca obligatoriamente que el recibo fue firmado por el CLIENTE (no por el asesor) antes de subirlo.')
      return
    }
    setUploadingCode(tipoDoc)
    try {
      const fd = new FormData()
      fd.append('etapa', etapa)
      fd.append('tipo_documento', tipoDoc)
      fd.append('firmado_por_cliente', requiresSig ? 'true' : 'false')
      fd.append('file', file)
      await api.post(`/api/documentos-legal/lead/${leadId}/upload`, fd)
      setMsg('Documento cargado correctamente.')
      loadAll()
    } catch (err) {
      setErrMsg(err?.response?.data?.detail || 'Error al subir archivo')
    } finally {
      setUploadingCode(null)
    }
  }

  const handleDelete = async (docId) => {
    try {
      await api.delete(`/api/documentos-legal/archivo/${docId}`)
      loadAll()
    } catch (err) {
      setErrMsg(err?.response?.data?.detail || 'No se pudo eliminar documento')
    }
  }

  const handleEnviarLegal = async () => {
    setErrMsg('')
    setMsg('')
    try {
      const res = await api.post(`/api/documentos-legal/lead/${leadId}/enviar-legal`)
      setMsg(res.data?.message || 'Expediente enviado a Bandeja Legal.')
      loadAll()
      if (onRefresh) onRefresh()
    } catch (err) {
      const det = err?.response?.data?.detail
      if (det?.missing_docs) {
        setErrMsg(`${det.message} Faltan: ${det.missing_docs.join(', ')}`)
      } else {
        setErrMsg(typeof det === 'string' ? det : 'Faltan documentos para enviar a Legal')
      }
    }
  }

  const handleCreateCotizacion = async (e) => {
    e.preventDefault()
    setErrMsg('')
    try {
      await api.post('/api/lotes-inventario/cotizar', {
        lead_id: leadId,
        proyecto: cotForm.proyecto || 'Palma del Río',
        manzana: cotForm.manzana,
        lote: cotForm.lote,
        area_m2: cotForm.area_m2 ? parseFloat(cotForm.area_m2) : null,
        moneda: cotForm.moneda,
        precio_lista: parseFloat(cotForm.precio_lista || 0),
        descuento: parseFloat(cotForm.descuento || 0),
        cuota_inicial: parseFloat(cotForm.cuota_inicial || 0),
        plazo_meses: parseInt(cotForm.plazo_meses || 12, 10),
        tasa_interes_anual: parseFloat(cotForm.tasa_interes_anual || 0),
      })
      setShowCotizador(false)
      setMsg('Cotización generada y vinculada al expediente del cliente.')
      loadAll()
    } catch (err) {
      setErrMsg(err?.response?.data?.detail || 'No se pudo generar la cotización')
    }
  }

  const sepChk = data?.checklist_separacion || { completados: 0, total: 3, items: [] }
  const vtaChk = data?.checklist_venta || { completados: 0, total: 6, items: [] }
  const currentChk = activeChecklist === 'separacion' ? sepChk : vtaChk

  return (
    <Card className="border-emerald-200/80 bg-emerald-50/20 dark:bg-[#121a29]">
      <CardHeader className="pb-2 flex flex-row items-center justify-between flex-wrap gap-2">
        <CardTitle className="text-sm font-semibold text-emerald-950 dark:text-emerald-200 flex items-center gap-2">
          <FileCheck2 size={16} className="text-emerald-600" />
          Checklist Documental, Legal y Cotizador
        </CardTitle>
        <div className="flex items-center gap-2">
          <span className="text-[11px] px-2 py-0.5 rounded-full font-semibold bg-white border">
            Legal: {(data?.legal_estado || 'sin_enviar').replace('_', ' ').toUpperCase()}
          </span>
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setShowCotizador(v => !v)}>
            <Calculator size={12} className="mr-1" /> Cotizar Lote
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-3 pt-1">
        {data?.legal_observaciones && (
          <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
            <b>Observación de Legal:</b> {data.legal_observaciones}
          </div>
        )}
        {data?.contrato_definitivo && (
          <div className="p-3 rounded-xl bg-emerald-100/80 border border-emerald-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div>
              <div className="font-bold text-emerald-950">Contrato Definitivo Listo para Imprimir</div>
              <div className="text-emerald-800 font-mono">
                {data.contrato_definitivo.codigo_correlativo || 'CTR'} · {data.contrato_definitivo.nombre_archivo}
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              className="h-8 text-xs bg-emerald-700 hover:bg-emerald-800 text-white shrink-0"
              onClick={() => openAuthenticatedFile(`/api/documentos-legal/archivo/${data.contrato_definitivo.id}`, { filename: data.contrato_definitivo.nombre_archivo }).catch(err => setErrMsg(err?.response?.data?.detail || 'No se pudo descargar el contrato'))}
            >
              <Printer size={12} className="mr-1.5" /> Descargar / Imprimir Contrato
            </Button>
          </div>
        )}
        {errMsg && <div className="p-2 rounded bg-rose-50 border border-rose-200 text-rose-700 text-xs">{errMsg}</div>}
        {msg && <div className="p-2 rounded bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs">{msg}</div>}

        {/* Selector Separación (3 docs) vs Venta / Legal (6 docs) */}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setActiveChecklist('separacion')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
              activeChecklist === 'separacion' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700'
            }`}
          >
            Separación ({sepChk.completados}/{sepChk.total})
          </button>
          <button
            type="button"
            onClick={() => setActiveChecklist('venta')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
              activeChecklist === 'venta' ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-white text-slate-700'
            }`}
          >
            Venta / Legal ({vtaChk.completados}/{vtaChk.total})
          </button>
        </div>

        {/* Checklist Items */}
        <div className="space-y-2">
          {currentChk.items.map(it => (
            <div key={it.code} className="bg-white dark:bg-slate-900/60 border rounded-lg p-2.5 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  {it.completado
                    ? <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
                    : <AlertCircle size={15} className="text-amber-500 shrink-0" />
                  }
                  <span className="font-medium">{it.label}</span>
                  {it.documento?.codigo_correlativo && (
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border">
                      {it.documento.codigo_correlativo}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {it.documento && (
                    <>
                      <button
                        type="button"
                        onClick={() => openAuthenticatedFile(`/api/documentos-legal/archivo/${it.documento.id}`, { filename: it.documento.nombre_archivo }).catch(err => setErrMsg(err?.response?.data?.detail || 'No se pudo abrir el documento'))}
                        className="text-indigo-700 font-semibold hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <FileText size={12} /> Ver
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(it.documento.id)}
                        className="text-rose-500 hover:text-rose-700"
                        title="Eliminar archivo"
                      >
                        <Trash2 size={12} />
                      </button>
                    </>
                  )}
                  <label className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer font-medium">
                    <Upload size={11} />
                    <span>{uploadingCode === it.code ? 'Subiendo...' : (it.documento ? 'Reemplazar' : 'Subir')}</span>
                    <input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"
                      className="hidden"
                      onChange={e => handleUpload(activeChecklist, it.code, it.requiere_firma_cliente, e.target.files?.[0])}
                    />
                  </label>
                </div>
              </div>

              {it.requiere_firma_cliente && !it.completado && (
                <label className="flex items-center gap-1.5 text-[11px] text-amber-800 bg-amber-50 px-2 py-1 rounded border border-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={firmadoCliente}
                    onChange={e => setFirmadoCliente(e.target.checked)}
                  />
                  Confirmo que el recibo está firmado por el CLIENTE (no por el asesor).
                </label>
              )}
            </div>
          ))}
        </div>

        {activeChecklist === 'venta' && (
          <div className="flex justify-end">
            <Button
              size="sm"
              onClick={handleEnviarLegal}
              disabled={!vtaChk.completo}
              className="h-8 text-xs bg-emerald-700 hover:bg-emerald-800 text-white"
            >
              <Send size={12} className="mr-1.5" /> Enviar Expediente 6/6 a Bandeja Legal
            </Button>
          </div>
        )}

        {/* Cotizador rápido embebido */}
        {showCotizador && (
          <form onSubmit={handleCreateCotizacion} className="p-3 bg-white dark:bg-slate-900 rounded-xl border space-y-2">
            <div className="text-xs font-bold text-slate-700">Nueva Cotización para este Lead</div>
            <div className="grid grid-cols-2 gap-2">
              <Input required placeholder="Proyecto" value={cotForm.proyecto} onChange={e => setCotForm(p => ({ ...p, proyecto: e.target.value }))} className="h-8 text-xs" />
              <div className="grid grid-cols-2 gap-1">
                <Input placeholder="Mz" value={cotForm.manzana} onChange={e => setCotForm(p => ({ ...p, manzana: e.target.value }))} className="h-8 text-xs" />
                <Input required placeholder="Lote" value={cotForm.lote} onChange={e => setCotForm(p => ({ ...p, lote: e.target.value }))} className="h-8 text-xs" />
              </div>
              <Input required type="number" step="0.01" placeholder="Precio Lista" value={cotForm.precio_lista} onChange={e => setCotForm(p => ({ ...p, precio_lista: e.target.value }))} className="h-8 text-xs" />
              <Input required type="number" step="0.01" placeholder="Cuota Inicial" value={cotForm.cuota_inicial} onChange={e => setCotForm(p => ({ ...p, cuota_inicial: e.target.value }))} className="h-8 text-xs" />
              <Input type="number" min={1} max={240} placeholder="Meses" value={cotForm.plazo_meses} onChange={e => setCotForm(p => ({ ...p, plazo_meses: e.target.value }))} className="h-8 text-xs" />
              <select value={cotForm.moneda} onChange={e => setCotForm(p => ({ ...p, moneda: e.target.value }))} className="h-8 text-xs border rounded px-2">
                <option value="PEN">PEN (S/)</option>
                <option value="USD">USD (US$)</option>
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => setShowCotizador(false)}>Cancelar</Button>
              <Button type="submit" size="sm">Guardar Cotización</Button>
            </div>
          </form>
        )}

        {cotizaciones.length > 0 && (
          <div className="pt-1 space-y-1">
            <div className="text-[11px] font-bold text-slate-500 uppercase">Cotizaciones Emitidas</div>
            {cotizaciones.slice(0, 3).map(c => (
              <div key={c.id} className="flex items-center justify-between text-xs bg-white px-2.5 py-1.5 rounded border">
                <span>
                  <b>{c.codigo}</b> · {c.proyecto} Mz.{c.manzana || '—'} Lt.{c.lote} · {c.moneda} {Number(c.precio_final).toLocaleString()} ({c.plazo_meses}m × {Number(c.cuota_mensual).toLocaleString()})
                </span>
                <button
                  type="button"
                  onClick={() => openAuthenticatedFile(`/api/lotes-inventario/cotizaciones/${c.id}/printable`, { html: true, filename: `${c.codigo}.html` }).catch(err => setErrMsg(err?.response?.data?.detail || 'No se pudo abrir la proforma'))}
                  className="text-indigo-700 font-semibold hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Printer size={12} /> PDF
                </button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
