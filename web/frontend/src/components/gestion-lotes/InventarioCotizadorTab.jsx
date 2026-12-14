import { useState, useEffect, useCallback } from 'react'
import { Building2, Calculator, Upload, Plus, Printer, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import useAuthStore from '@/store/authStore'
import { hasPermission } from '@/lib/permissions'
import api from '@/lib/api'
import { openAuthenticatedFile } from '@/lib/authFileViewer'

const ESTADOS_LOTE = {
  disponible: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  separado: 'bg-amber-100 text-amber-800 border-amber-200',
  vendido: 'bg-rose-100 text-rose-800 border-rose-200',
  bloqueado: 'bg-slate-200 text-slate-700 border-slate-300',
}

export default function InventarioCotizadorTab() {
  const { user } = useAuthStore()
  const canManage = user?.role === 'admin' || hasPermission(user, 'lotes.manage')

  const [resumen, setResumen] = useState({ totales: {}, por_proyecto: [] })
  const [lotes, setLotes] = useState([])
  const [proyectosCatalogo, setProyectosCatalogo] = useState([])
  const [proyectoFilter, setProyectoFilter] = useState('')
  const [estadoFilter, setEstadoFilter] = useState('disponible')
  const [search, setSearch] = useState('')
  const [showLoteModal, setShowLoteModal] = useState(false)
  const [quoteModal, setQuoteModal] = useState(null)
  const [quoteRes, setQuoteRes] = useState(null)
  const [msg, setMsg] = useState('')

  const [loteForm, setLoteForm] = useState({
    proyecto: '', manzana: '', lote: '', etapa: '', area_m2: '', moneda: 'PEN', precio_lista: '', inicial_minima_pct: 10, estado: 'disponible',
  })

  const [cotForm, setCotForm] = useState({
    descuento: 0, cuota_inicial: 0, plazo_meses: 24, tasa_interes_anual: 0, observaciones: '',
  })

  const loadData = useCallback(async () => {
    const r1 = await api.get('/api/lotes-inventario/resumen')
    setResumen(r1.data || { totales: {}, por_proyecto: [] })
    if (!proyectoFilter) {
      setLotes([])
      return
    }
    const r2 = await api.get('/api/lotes-inventario', {
      params: {
        proyecto: proyectoFilter,
        estado: estadoFilter || undefined,
        search: search.trim() || undefined,
      },
    })
    setLotes(r2.data?.items || [])
  }, [proyectoFilter, estadoFilter, search])

  useEffect(() => {
    api.get('/api/proyectos').then(r => {
      if (Array.isArray(r.data)) setProyectosCatalogo(r.data)
    }).catch(() => {})
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  const handleSaveLote = async (e) => {
    e.preventDefault()
    await api.post('/api/lotes-inventario', {
      ...loteForm,
      area_m2: loteForm.area_m2 ? parseFloat(loteForm.area_m2) : null,
      precio_lista: parseFloat(loteForm.precio_lista || 0),
      inicial_minima_pct: parseFloat(loteForm.inicial_minima_pct || 10),
    })
    setShowLoteModal(false)
    setLoteForm({ proyecto: '', manzana: '', lote: '', etapa: '', area_m2: '', moneda: 'PEN', precio_lista: '', inicial_minima_pct: 10, estado: 'disponible' })
    loadData()
  }

  const handleExcelUpload = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const fd = new FormData()
    fd.append('file', file)
    const res = await api.post('/api/lotes-inventario/import-excel', fd)
    setMsg(res.data?.message || 'Inventario importado')
    loadData()
  }

  const handleLiberarLote = async (lote) => {
    if (!window.confirm(`¿Liberar el lote ${lote.proyecto} Mz.${lote.manzana || '—'} Lt.${lote.lote} y marcarlo como DISPONIBLE en tiempo real?`)) return
    try {
      const res = await api.post(`/api/lotes-inventario/${lote.id}/liberar`)
      setMsg(res.data?.message || 'Lote liberado en inventario')
      loadData()
    } catch (err) {
      setMsg(err?.response?.data?.detail || 'No se pudo liberar el lote')
    }
  }

  const openCotizador = (lote) => {
    const inicialSug = Math.round((lote.precio_lista * (lote.inicial_minima_pct || 10)) / 100)
    setQuoteModal(lote)
    setQuoteRes(null)
    setCotForm({
      descuento: 0,
      cuota_inicial: inicialSug,
      plazo_meses: 24,
      tasa_interes_anual: 0,
      observaciones: '',
    })
  }

  const handleCotizar = async (e) => {
    e.preventDefault()
    if (!quoteModal) return
    const res = await api.post('/api/lotes-inventario/cotizar', {
      lote_id: quoteModal.id,
      proyecto: quoteModal.proyecto,
      manzana: quoteModal.manzana,
      lote: quoteModal.lote,
      area_m2: quoteModal.area_m2,
      moneda: quoteModal.moneda,
      precio_lista: quoteModal.precio_lista,
      descuento: parseFloat(cotForm.descuento || 0),
      cuota_inicial: parseFloat(cotForm.cuota_inicial || 0),
      plazo_meses: parseInt(cotForm.plazo_meses || 12, 10),
      tasa_interes_anual: parseFloat(cotForm.tasa_interes_anual || 0),
      observaciones: cotForm.observaciones,
    })
    setQuoteRes(res.data)
  }

  const tot = resumen.totales || {}
  const proyectosOpciones = Array.from(new Set([
    ...proyectosCatalogo.map(p => p.nombre || p),
    ...(resumen.por_proyecto || []).map(p => p.proyecto),
  ].filter(Boolean))).sort()

  return (
    <div className="space-y-5">
      {/* Filtro obligatorio por proyecto + listado simple */}
      <div className="bg-white dark:bg-[#121a29] p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2 items-center">
          <div className="flex items-center gap-2">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
              Proyecto <span className="text-rose-500">*</span>
            </label>
            <select
              value={proyectoFilter}
              onChange={e => setProyectoFilter(e.target.value)}
              className="h-9 text-sm font-semibold border border-indigo-300 rounded-md px-3 bg-white dark:bg-slate-900 min-w-[220px]"
            >
              <option value="">— Selecciona un proyecto —</option>
              {proyectosOpciones.map(p => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>

          <select value={estadoFilter} onChange={e => setEstadoFilter(e.target.value)} className="h-9 text-sm border rounded-md px-3 bg-white dark:bg-slate-900">
            <option value="disponible">Solo disponibles</option>
            <option value="">Todos los estados</option>
            <option value="separado">Separado</option>
            <option value="vendido">Vendido</option>
            <option value="bloqueado">Bloqueado</option>
          </select>

          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar manzana o lote..." className="w-48 h-9 text-sm" />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-slate-500 mr-1">
            Disp: <b className="text-emerald-600">{tot.disponibles || 0}</b> · Sep: <b className="text-amber-600">{tot.separados || 0}</b> · Vend: <b className="text-rose-600">{tot.vendidos || 0}</b>
          </span>
          <Button size="sm" variant="outline" onClick={loadData}><RefreshCw size={14} className="mr-1" /> Actualizar</Button>
          {canManage && (
            <>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium cursor-pointer hover:bg-slate-50">
                <Upload size={14} /> Importar Excel
                <input type="file" accept=".xlsx,.xls" onChange={handleExcelUpload} className="hidden" />
              </label>
              <Button size="sm" onClick={() => setShowLoteModal(true)}>
                <Plus size={14} className="mr-1" /> Agregar Lote
              </Button>
            </>
          )}
        </div>
      </div>

      {msg && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">{msg}</div>}

      {/* Tabla Inventario Simple */}
      <div className="bg-white dark:bg-[#121a29] rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 dark:bg-slate-900/70 text-xs uppercase text-slate-500 border-b">
            <tr>
              <th className="px-4 py-3">Proyecto</th>
              <th className="px-4 py-3">Mz / Lote</th>
              <th className="px-4 py-3">Área m²</th>
              <th className="px-4 py-3">Precio Lista</th>
              <th className="px-4 py-3">Inicial Mín.</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3 text-right">Cotizar</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {!proyectoFilter ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                  <Building2 size={24} className="mx-auto mb-2 text-indigo-500 opacity-80" />
                  <div className="font-semibold text-sm">Selecciona un proyecto arriba para consultar sus lotes disponibles.</div>
                  <div className="text-xs text-slate-400 mt-0.5">El filtro por proyecto es obligatorio para mantener una vista ágil y clara.</div>
                </td>
              </tr>
            ) : lotes.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">Sin lotes registrados en inventario.</td></tr>
            ) : lotes.map(l => {
              const sim = l.moneda === 'USD' ? 'US$' : 'S/'
              return (
                <tr key={l.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3 font-semibold">{l.proyecto}</td>
                  <td className="px-4 py-3">Mz. {l.manzana || '—'} · Lt. <b>{l.lote}</b></td>
                  <td className="px-4 py-3">{l.area_m2 ? `${l.area_m2} m²` : '—'}</td>
                  <td className="px-4 py-3 font-bold">{sim} {Number(l.precio_lista || 0).toLocaleString()}</td>
                  <td className="px-4 py-3 text-xs">{l.inicial_minima_pct}%</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 text-xs font-semibold rounded-full border ${ESTADOS_LOTE[l.estado] || ''}`}>
                      {(l.estado || '').toUpperCase()}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                    {canManage && l.estado !== 'disponible' && (
                      <Button size="sm" variant="outline" className="text-emerald-700 border-emerald-300" onClick={() => handleLiberarLote(l)}>
                        Liberar
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => openCotizador(l)}>
                      <Calculator size={13} className="mr-1" /> Cotizar
                    </Button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Modal Nuevo Lote */}
      {showLoteModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveLote} className="bg-white dark:bg-[#121a29] rounded-2xl max-w-md w-full p-5 space-y-3 border shadow-xl">
            <h2 className="font-bold text-base border-b pb-2">Registrar Lote en Inventario</h2>
            <Input required placeholder="Proyecto *" value={loteForm.proyecto} onChange={e => setLoteForm(p => ({ ...p, proyecto: e.target.value }))} />
            <div className="grid grid-cols-2 gap-2">
              <Input placeholder="Manzana" value={loteForm.manzana} onChange={e => setLoteForm(p => ({ ...p, manzana: e.target.value }))} />
              <Input required placeholder="Lote *" value={loteForm.lote} onChange={e => setLoteForm(p => ({ ...p, lote: e.target.value }))} />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Input type="number" step="0.01" placeholder="Área m²" value={loteForm.area_m2} onChange={e => setLoteForm(p => ({ ...p, area_m2: e.target.value }))} />
              <select value={loteForm.moneda} onChange={e => setLoteForm(p => ({ ...p, moneda: e.target.value }))} className="border rounded-md px-2 text-sm">
                <option value="PEN">PEN (S/)</option>
                <option value="USD">USD (US$)</option>
              </select>
              <Input required type="number" step="0.01" placeholder="Precio *" value={loteForm.precio_lista} onChange={e => setLoteForm(p => ({ ...p, precio_lista: e.target.value }))} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input type="number" step="0.5" placeholder="% Inicial mín." value={loteForm.inicial_minima_pct} onChange={e => setLoteForm(p => ({ ...p, inicial_minima_pct: e.target.value }))} />
              <select value={loteForm.estado} onChange={e => setLoteForm(p => ({ ...p, estado: e.target.value }))} className="border rounded-md px-2 text-sm">
                <option value="disponible">Disponible</option>
                <option value="separado">Separado</option>
                <option value="vendido">Vendido</option>
                <option value="bloqueado">Bloqueado</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowLoteModal(false)}>Cancelar</Button>
              <Button type="submit">Guardar Lote</Button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Cotizador */}
      {quoteModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleCotizar} className="bg-white dark:bg-[#121a29] rounded-2xl max-w-md w-full p-5 space-y-3 border shadow-xl">
            <h2 className="font-bold text-base border-b pb-2">
              Cotizador — {quoteModal.proyecto} · Mz. {quoteModal.manzana || '—'} Lt. {quoteModal.lote}
            </h2>
            <div className="text-xs bg-slate-50 p-2.5 rounded-lg flex justify-between">
              <span>Precio Lista: <b>{quoteModal.moneda} {Number(quoteModal.precio_lista).toLocaleString()}</b></span>
              <span>Área: <b>{quoteModal.area_m2 || '—'} m²</b></span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold">Descuento ({quoteModal.moneda})</label>
                <Input type="number" min={0} value={cotForm.descuento} onChange={e => setCotForm(p => ({ ...p, descuento: e.target.value }))} className="mt-1 h-9" />
              </div>
              <div>
                <label className="text-xs font-semibold">Cuota Inicial ({quoteModal.moneda})</label>
                <Input type="number" min={0} value={cotForm.cuota_inicial} onChange={e => setCotForm(p => ({ ...p, cuota_inicial: e.target.value }))} className="mt-1 h-9" />
              </div>
              <div>
                <label className="text-xs font-semibold">Plazo (meses)</label>
                <Input type="number" min={1} max={240} value={cotForm.plazo_meses} onChange={e => setCotForm(p => ({ ...p, plazo_meses: e.target.value }))} className="mt-1 h-9" />
              </div>
              <div>
                <label className="text-xs font-semibold">Tasa Anual (%)</label>
                <Input type="number" step="0.1" min={0} max={100} value={cotForm.tasa_interes_anual} onChange={e => setCotForm(p => ({ ...p, tasa_interes_anual: e.target.value }))} className="mt-1 h-9" />
              </div>
            </div>
            <Input placeholder="Observaciones comerciales" value={cotForm.observaciones} onChange={e => setCotForm(p => ({ ...p, observaciones: e.target.value }))} />

            {quoteRes && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs space-y-1">
                <div className="font-bold text-emerald-900">Cotización {quoteRes.codigo} generada</div>
                <div>Precio Final: <b>{quoteRes.moneda} {Number(quoteRes.precio_final).toLocaleString()}</b></div>
                <div>Saldo Financiar: <b>{quoteRes.moneda} {Number(quoteRes.monto_financiar).toLocaleString()}</b></div>
                <div>Cuota Mensual ({quoteRes.plazo_meses} meses): <b className="text-sm">{quoteRes.moneda} {Number(quoteRes.cuota_mensual).toLocaleString()}</b></div>
                <button
                  type="button"
                  onClick={() => openAuthenticatedFile(`/api/lotes-inventario/cotizaciones/${quoteRes.id}/printable`, { html: true, filename: `${quoteRes.codigo}.html` }).catch(err => setMsg(err?.response?.data?.detail || 'No se pudo abrir la proforma'))}
                  className="inline-flex items-center gap-1 text-indigo-700 font-bold underline mt-1 cursor-pointer"
                >
                  <Printer size={12} /> Abrir Proforma Imprimible / PDF
                </button>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setQuoteModal(null)}>Cerrar</Button>
              <Button type="submit">Generar Cotización</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
