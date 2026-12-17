import { useState, useEffect, useCallback } from 'react'
import { DollarSign, ShieldAlert, RefreshCw, Plus, Trash2, Pencil, Sliders, FileCheck2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import api from '@/lib/api'

const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre',
]

export default function ComisionesGerencia() {
  const now = new Date()
  const [anio, setAnio] = useState(now.getFullYear())
  const [mes, setMes] = useState(now.getMonth() + 1)
  const [pctAsesor, setPctAsesor] = useState(2.0)
  const [pctSegundaVoz, setPctSegundaVoz] = useState(1.0)
  const [pctSupervisor, setPctSupervisor] = useState(0.5)
  const [soloValidadas, setSoloValidadas] = useState(false)
  const [aplicarSegundaVenta, setAplicarSegundaVenta] = useState(true)
  const [data, setData] = useState({ totales: {}, items: [], detalle_ventas: [], pendientes_legal: {} })
  const [reglas, setReglas] = useState([])
  const [proyectos, setProyectos] = useState([])
  const [activeTab, setActiveTab] = useState('resumen') // 'resumen' | 'reglas'
  const [error, setError] = useState('')
  const [okMsg, setOkMsg] = useState('')

  // Modal regla
  const [reglaModal, setReglaModal] = useState(false)
  const [reglaForm, setReglaForm] = useState({
    id: null, proyecto: '', inicial_desde_pct: 0, inicial_hasta_pct: 100,
    pct_comision_asesor: 2.0, pct_comision_segunda_voz: 1.0, pct_comision_supervisor: 0.5, notas: '',
  })

  // Modal cargar venta histórica/manual (ej. ventas de noviembre)
  const [ventaModal, setVentaModal] = useState(false)
  const [ventaForm, setVentaForm] = useState({
    asesor: '', cliente: '', proyecto: '', manzana: '', lote: '', costo_lote: '',
    monto_inicial: '', pct_inicial: '', moneda: 'PEN', tipo_cierre: 'Cierre autónomo',
    fecha_venta: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`,
  })

  const loadData = useCallback(async () => {
    setError('')
    try {
      const [res, rReglas] = await Promise.all([
        api.get('/api/estrategias-roi/comisiones', {
          params: {
            anio,
            mes,
            pct_asesor: pctAsesor,
            pct_segunda_voz: pctSegundaVoz,
            pct_supervisor: pctSupervisor,
            solo_validadas: soloValidadas,
            aplicar_segunda_venta: aplicarSegundaVenta,
          },
        }),
        api.get('/api/estrategias-roi/comisiones/reglas'),
      ])
      setData(res.data || { totales: {}, items: [], detalle_ventas: [], pendientes_legal: {} })
      setReglas(rReglas.data?.items || [])
    } catch (e) {
      setError(e?.response?.data?.detail || 'Acceso restringido a Gerencia')
    }
  }, [anio, mes, pctAsesor, pctSegundaVoz, pctSupervisor, soloValidadas, aplicarSegundaVenta])

  useEffect(() => {
    loadData()
  }, [loadData])

  useEffect(() => {
    api.get('/api/proyectos').then(r => {
      if (Array.isArray(r.data)) setProyectos(r.data)
    }).catch(() => {})
  }, [])

  const handleSaveRegla = async (e) => {
    e.preventDefault()
    setError('')
    setOkMsg('')
    try {
      await api.post('/api/estrategias-roi/comisiones/reglas', {
        id: reglaForm.id || undefined,
        proyecto: reglaForm.proyecto,
        inicial_desde_pct: parseFloat(reglaForm.inicial_desde_pct || 0),
        inicial_hasta_pct: parseFloat(reglaForm.inicial_hasta_pct || 100),
        pct_comision_asesor: parseFloat(reglaForm.pct_comision_asesor || 0),
        pct_comision_segunda_voz: parseFloat(reglaForm.pct_comision_segunda_voz || 0),
        pct_comision_supervisor: parseFloat(reglaForm.pct_comision_supervisor || 0),
        notas: reglaForm.notas || null,
      })
      setReglaModal(false)
      setOkMsg('Regla comisional guardada.')
      loadData()
    } catch (err) {
      setError(err?.response?.data?.detail || 'Error al guardar regla')
    }
  }

  const handleDeleteRegla = async (id) => {
    if (!window.confirm('¿Eliminar esta regla comisional?')) return
    await api.delete(`/api/estrategias-roi/comisiones/reglas/${id}`)
    loadData()
  }

  const handleSaveVentaManual = async (e) => {
    e.preventDefault()
    setError('')
    setOkMsg('')
    try {
      const res = await api.post('/api/estrategias-roi/comisiones/cargar-venta', {
        ...ventaForm,
        costo_lote: parseFloat(ventaForm.costo_lote),
        monto_inicial: ventaForm.monto_inicial !== '' ? parseFloat(ventaForm.monto_inicial) : null,
        pct_inicial: ventaForm.pct_inicial !== '' ? parseFloat(ventaForm.pct_inicial) : null,
      })
      setVentaModal(false)
      setOkMsg(`Venta registrada (${res.data?.codigo_correlativo}). Inventario actualizado (${res.data?.lote_accion}) y comisión generada: ${res.data?.pct_comision_aplicado}% (S/ ${Number(res.data?.comision_asesor || 0).toLocaleString()}).`)
      loadData()
    } catch (err) {
      setError(err?.response?.data?.detail || 'No se pudo cargar la venta')
    }
  }

  const tot = data.totales || {}

  return (
    <div className="p-3 sm:p-6 max-w-[1600px] mx-auto space-y-5">
      <div className="bg-white dark:bg-[#121a29] p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
            <DollarSign size={22} />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">Comisiones Gerenciales</h1>
              <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">Acceso Restringido</span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Cálculo automático según proyecto y porcentaje de inicial pagado. Sincronizado en tiempo real con Venta cerrada e Inventario.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select value={mes} onChange={e => setMes(parseInt(e.target.value, 10))} className="h-9 text-sm border rounded-md px-3 bg-white dark:bg-slate-900">
            {MESES.map((m, idx) => <option key={m} value={idx + 1}>{m}</option>)}
          </select>
          <Input type="number" value={anio} onChange={e => setAnio(parseInt(e.target.value || now.getFullYear(), 10))} className="w-24 h-9 text-sm" />
          <label className="flex items-center gap-1.5 text-xs bg-slate-50 border rounded-md px-2.5 h-9 cursor-pointer">
            <input type="checkbox" checked={soloValidadas} onChange={e => setSoloValidadas(e.target.checked)} />
            Solo validadas por Legal
          </label>
          <label className="flex items-center gap-1.5 text-xs bg-indigo-50/70 border border-indigo-200 text-indigo-900 rounded-md px-2.5 h-9 cursor-pointer font-medium">
            <input type="checkbox" checked={aplicarSegundaVenta} onChange={e => setAplicarSegundaVenta(e.target.checked)} />
            Desde 2da venta
          </label>
          <Button size="sm" variant="outline" onClick={() => setVentaModal(true)}>
            <Plus size={14} className="mr-1" /> Cargar Venta
          </Button>
          <Button variant="outline" size="sm" onClick={loadData}><RefreshCw size={14} /></Button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('resumen')}
          className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'resumen' ? 'bg-emerald-600 text-white shadow-xs' : 'bg-white border text-slate-600 hover:bg-slate-50'
          }`}
        >
          <FileCheck2 size={14} /> Resumen y Operaciones ({(data.detalle_ventas || []).length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('reglas')}
          className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'reglas' ? 'bg-indigo-600 text-white shadow-xs' : 'bg-white border text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Sliders size={14} /> Tabla de Reglas por Proyecto / % Inicial ({reglas.length})
        </button>
      </div>

      {okMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">{okMsg}</div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2 text-sm">
          <ShieldAlert size={18} /> {error}
        </div>
      )}

      {activeTab === 'resumen' ? (
        <>
          <div className="px-3.5 py-2 rounded-xl bg-indigo-50/70 border border-indigo-200 text-indigo-900 text-xs flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Cuadro oficial vigente:</strong> Puerto Madero (I, II, III / Puerto) e Illary / Sierra Dorada · <strong>Se comisiona a partir de la segunda venta del mes</strong>.
            </span>
            {!aplicarSegundaVenta && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800">Simulando desde 1ra venta</span>
            )}
          </div>

          {soloValidadas && (data.pendientes_legal?.cantidad || 0) > 0 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex flex-wrap items-center justify-between gap-2">
              <span>
                Hay <b>{data.pendientes_legal.cantidad}</b> cierre(s) (S/ {Number(data.pendientes_legal.volumen || 0).toLocaleString()}) esperando aprobación de Legal.
              </span>
              <button type="button" onClick={() => setSoloValidadas(false)} className="font-bold underline cursor-pointer">
                Ver todos sin filtrar
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: 'Volumen Ventas Cerradas', val: `S/ ${Number(tot.volumen_ventas || 0).toLocaleString()}` },
              { label: 'Comisiones Asesores', val: `S/ ${Number(tot.comisiones_asesores || 0).toLocaleString()}` },
              { label: 'Comisiones Supervisión', val: `S/ ${Number(tot.comisiones_supervisores || 0).toLocaleString()}` },
              { label: 'Pool Total Comisiones', val: `S/ ${Number(tot.total_comisiones || 0).toLocaleString()}` },
            ].map(k => (
              <div key={k.label} className="bg-white dark:bg-[#121a29] p-4 rounded-xl border border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500">{k.label}</p>
                <p className="text-xl font-bold mt-1 text-emerald-700">{k.val}</p>
              </div>
            ))}
          </div>

          <div className="bg-white dark:bg-[#121a29] rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
            <div className="px-4 py-3 border-b bg-slate-50/60 font-bold text-xs uppercase text-slate-600">
              Consolidado por Asesor ({MESES[mes - 1]} {anio})
            </div>
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/70 text-xs uppercase text-slate-500 border-b">
                <tr>
                  <th className="px-4 py-3">Asesor</th>
                  <th className="px-4 py-3 text-right">Separaciones</th>
                  <th className="px-4 py-3 text-right">Cierres Autónomos</th>
                  <th className="px-4 py-3 text-right">Cierres 2da Voz</th>
                  <th className="px-4 py-3 text-right">Volumen Ventas</th>
                  <th className="px-4 py-3 text-right">Comisión Asesor</th>
                  <th className="px-4 py-3 text-right">Comisión Sup.</th>
                  <th className="px-4 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(data.items || []).length === 0 ? (
                  <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">Sin operaciones registradas en este período.</td></tr>
                ) : (data.items || []).map(it => (
                  <tr key={it.asesor} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 font-semibold">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span>{it.asesor}</span>
                        {aplicarSegundaVenta && (it.ventas ?? 0) < 2 && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                            Requiere 2da venta
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">{it.separaciones}</td>
                    <td className="px-4 py-3 text-right font-bold">{it.ventas_autonomas ?? it.ventas}</td>
                    <td className="px-4 py-3 text-right">{it.ventas_segunda_voz ?? 0}</td>
                    <td className="px-4 py-3 text-right">S/ {Number(it.volumen_ventas).toLocaleString()}</td>
                    <td className="px-4 py-3 text-right text-emerald-700 font-semibold">S/ {Number(it.comision_asesor).toLocaleString()}</td>
                    <td className="px-4 py-3 text-right text-indigo-700">S/ {Number(it.comision_supervisor).toLocaleString()}</td>
                    <td className="px-4 py-3 text-right font-bold">S/ {Number(it.total_comisiones).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white dark:bg-[#121a29] rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
            <div className="px-4 py-3 border-b bg-slate-50/60 font-bold text-xs uppercase text-slate-600">
              Detalle de Ventas Cerradas y Comisión Calculada
            </div>
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/70 uppercase text-slate-500 border-b">
                <tr>
                  <th className="px-3 py-2.5">Código / Fecha</th>
                  <th className="px-3 py-2.5">Asesor</th>
                  <th className="px-3 py-2.5">Cliente</th>
                  <th className="px-3 py-2.5">Proyecto / Lote</th>
                  <th className="px-3 py-2.5 text-right">Costo Lote</th>
                  <th className="px-3 py-2.5 text-right">Inicial Pagada</th>
                  <th className="px-3 py-2.5 text-right">% Regla</th>
                  <th className="px-3 py-2.5 text-right">Comisión Asesor</th>
                  <th className="px-3 py-2.5">Regla / Estado</th>
                  <th className="px-3 py-2.5">Legal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(data.detalle_ventas || []).length === 0 ? (
                  <tr><td colSpan={10} className="px-4 py-8 text-center text-slate-400">Sin ventas cerradas en {MESES[mes - 1]} {anio}.</td></tr>
                ) : (data.detalle_ventas || []).map(v => (
                  <tr key={v.id} className="hover:bg-slate-50/60">
                    <td className="px-3 py-2.5">
                      <div className="font-mono font-bold text-slate-700">{v.codigo}</div>
                      <div className="text-[11px] text-slate-400">{v.fecha}</div>
                    </td>
                    <td className="px-3 py-2.5 font-semibold">{v.asesor}</td>
                    <td className="px-3 py-2.5">{v.cliente}</td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-indigo-700">{v.proyecto}</div>
                      <div className="text-[11px] text-slate-500">Lote: {v.lote}</div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold">{v.moneda} {Number(v.costo_lote || 0).toLocaleString()}</td>
                    <td className="px-3 py-2.5 text-right">
                      <div>{v.moneda} {Number(v.monto_inicial || 0).toLocaleString()}</div>
                      <div className="text-[11px] font-bold text-indigo-600">{Number(v.pct_inicial || 0).toFixed(2)}%</div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold">
                      {Number(v.comision_pct || 0) <= 0 ? (
                        <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px]">NO APLICA</span>
                      ) : `${v.comision_pct}%`}
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold text-emerald-700">
                      {v.moneda} {Number(v.comision_asesor || 0).toLocaleString()}
                    </td>
                    <td className="px-3 py-2.5">
                      {v.comision_estado === 'primera_venta_no_comisiona' ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                          #{v.venta_nro_mes} · No comisiona (1ra venta)
                        </span>
                      ) : v.comision_estado === 'no_aplica' ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800">
                          #{v.venta_nro_mes} · NO APLICA
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                          #{v.venta_nro_mes} · Comisionable
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        v.legal_estado === 'aprobado'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}>
                        {v.legal_estado === 'aprobado' ? 'Aprobado' : 'Pendiente'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="bg-white dark:bg-[#121a29] rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-800">Tabla de Reglas Comisionales por Proyecto y % de Inicial</h2>
              <p className="text-xs text-slate-500">
                La comisión varía según el proyecto y escala según el porcentaje de cuota inicial pagada. Use "*" para regla general por defecto.
              </p>
            </div>
            <Button
              size="sm"
              onClick={() => {
                setReglaForm({
                  id: null, proyecto: '', inicial_desde_pct: 0, inicial_hasta_pct: 100,
                  pct_comision_asesor: 2.0, pct_comision_segunda_voz: 1.0, pct_comision_supervisor: 0.5, notas: '',
                })
                setReglaModal(true)
              }}
            >
              <Plus size={14} className="mr-1" /> Nueva Regla
            </Button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 uppercase text-slate-500 border-b">
                <tr>
                  <th className="px-3 py-2.5">Proyecto</th>
                  <th className="px-3 py-2.5 text-right">% Inicial Desde</th>
                  <th className="px-3 py-2.5 text-right">% Inicial Hasta</th>
                  <th className="px-3 py-2.5 text-right">% Asesor (Autónomo)</th>
                  <th className="px-3 py-2.5 text-right">% 2da Voz</th>
                  <th className="px-3 py-2.5 text-right">% Supervisor</th>
                  <th className="px-3 py-2.5">Notas</th>
                  <th className="px-3 py-2.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {reglas.map(rg => (
                  <tr key={rg.id} className="hover:bg-slate-50/60">
                    <td className="px-3 py-2.5 font-bold text-indigo-700">{rg.proyecto === '*' ? '* (Por defecto)' : rg.proyecto}</td>
                    <td className="px-3 py-2.5 text-right">{rg.inicial_desde_pct}%</td>
                    <td className="px-3 py-2.5 text-right">{rg.inicial_hasta_pct}%</td>
                    <td className="px-3 py-2.5 text-right font-bold">
                      {Number(rg.pct_comision_asesor || 0) <= 0 ? (
                        <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px]">NO APLICA</span>
                      ) : (
                        <span className="text-emerald-700">{rg.pct_comision_asesor}%</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">{Number(rg.pct_comision_segunda_voz || 0) <= 0 ? '—' : `${rg.pct_comision_segunda_voz}%`}</td>
                    <td className="px-3 py-2.5 text-right">{rg.pct_comision_supervisor}%</td>
                    <td className="px-3 py-2.5 text-slate-500">{rg.notas || '—'}</td>
                    <td className="px-3 py-2.5 text-right space-x-1 whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2"
                        onClick={() => {
                          setReglaForm({
                            ...rg,
                            inicial_desde_pct: Number(Number(rg.inicial_desde_pct ?? 0).toFixed(2)),
                            inicial_hasta_pct: Number(Number(rg.inicial_hasta_pct ?? 100).toFixed(2)),
                            pct_comision_asesor: Number(Number(rg.pct_comision_asesor ?? 0).toFixed(3)),
                            pct_comision_segunda_voz: Number(Number(rg.pct_comision_segunda_voz ?? 0).toFixed(3)),
                            pct_comision_supervisor: Number(Number(rg.pct_comision_supervisor ?? 0).toFixed(3)),
                            notas: rg.notas || '',
                          })
                          setReglaModal(true)
                        }}
                      >
                        <Pencil size={12} />
                      </Button>
                      <Button size="sm" variant="ghost" className="h-7 px-2 text-rose-600" onClick={() => handleDeleteRegla(rg.id)}>
                        <Trash2 size={12} />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Regla */}
      {reglaModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveRegla} className="bg-white dark:bg-[#121a29] rounded-2xl max-w-md w-full p-5 space-y-3 border shadow-xl">
            <h2 className="font-bold text-base border-b pb-2">{reglaForm.id ? 'Editar Regla Comisional' : 'Nueva Regla Comisional'}</h2>
            <div>
              <label className="text-xs font-semibold">Proyecto * (o "*" para general)</label>
              <Input
                required
                list="com-proy-list"
                value={reglaForm.proyecto}
                onChange={e => setReglaForm(p => ({ ...p, proyecto: e.target.value }))}
                placeholder="Ej: Puerto Madero, Illary, Sierra Dorada, *"
                className="mt-1 h-9"
              />
              <datalist id="com-proy-list">
                <option value="*" />
                <option value="Puerto Madero" />
                <option value="Illary" />
                <option value="Sierra Dorada" />
                {proyectos.map(pr => <option key={pr.id || pr.nombre} value={pr.nombre || pr} />)}
              </datalist>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-semibold">% Inicial Desde *</label>
                <Input type="number" step="0.01" min={0} max={100} required value={reglaForm.inicial_desde_pct} onChange={e => setReglaForm(p => ({ ...p, inicial_desde_pct: e.target.value }))} className="mt-1 h-9" />
              </div>
              <div>
                <label className="text-xs font-semibold">% Inicial Hasta *</label>
                <Input type="number" step="0.01" min={0} max={100} required value={reglaForm.inicial_hasta_pct} onChange={e => setReglaForm(p => ({ ...p, inicial_hasta_pct: e.target.value }))} className="mt-1 h-9" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-xs font-semibold">% Asesor *</label>
                <Input type="number" step="0.01" min={0} max={50} required value={reglaForm.pct_comision_asesor} onChange={e => setReglaForm(p => ({ ...p, pct_comision_asesor: e.target.value }))} className="mt-1 h-9" />
              </div>
              <div>
                <label className="text-xs font-semibold">% 2da Voz *</label>
                <Input type="number" step="0.01" min={0} max={50} required value={reglaForm.pct_comision_segunda_voz} onChange={e => setReglaForm(p => ({ ...p, pct_comision_segunda_voz: e.target.value }))} className="mt-1 h-9" />
              </div>
              <div>
                <label className="text-xs font-semibold">% Sup. *</label>
                <Input type="number" step="0.01" min={0} max={50} required value={reglaForm.pct_comision_supervisor} onChange={e => setReglaForm(p => ({ ...p, pct_comision_supervisor: e.target.value }))} className="mt-1 h-9" />
              </div>
            </div>
            <Input placeholder="Notas / descripción de tramo" value={reglaForm.notas} onChange={e => setReglaForm(p => ({ ...p, notas: e.target.value }))} />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setReglaModal(false)}>Cancelar</Button>
              <Button type="submit">Guardar Regla</Button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Cargar Venta Manual */}
      {ventaModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveVentaManual} className="bg-white dark:bg-[#121a29] rounded-2xl max-w-md w-full p-5 space-y-3 border shadow-xl">
            <h2 className="font-bold text-base border-b pb-2">Cargar Venta Cerrada (Inventario + Comisión)</h2>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-semibold">Asesor *</label>
                <Input required placeholder="Ej: Ana Montes / Rosmery" value={ventaForm.asesor} onChange={e => setVentaForm(p => ({ ...p, asesor: e.target.value }))} className="mt-1 h-9" />
              </div>
              <div>
                <label className="text-xs font-semibold">Fecha Venta *</label>
                <Input required type="date" value={ventaForm.fecha_venta} onChange={e => setVentaForm(p => ({ ...p, fecha_venta: e.target.value }))} className="mt-1 h-9" />
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold">Cliente</label>
              <Input placeholder="Nombre completo del cliente (opcional)" value={ventaForm.cliente} onChange={e => setVentaForm(p => ({ ...p, cliente: e.target.value }))} className="mt-1 h-9" />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="text-xs font-semibold">Proyecto *</label>
                <Input required list="com-proy-list" value={ventaForm.proyecto} onChange={e => setVentaForm(p => ({ ...p, proyecto: e.target.value }))} placeholder="Ej: Illary" className="mt-1 h-9" />
              </div>
              <div>
                <label className="text-xs font-semibold">Moneda</label>
                <select value={ventaForm.moneda} onChange={e => setVentaForm(p => ({ ...p, moneda: e.target.value }))} className="w-full mt-1 h-9 border rounded-md px-2 text-sm">
                  <option value="PEN">PEN (S/)</option>
                  <option value="USD">USD (US$)</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-xs font-semibold">Manzana</label>
                <Input placeholder="Mz." value={ventaForm.manzana} onChange={e => setVentaForm(p => ({ ...p, manzana: e.target.value }))} className="mt-1 h-9" />
              </div>
              <div>
                <label className="text-xs font-semibold">Lote *</label>
                <Input required placeholder="Lt." value={ventaForm.lote} onChange={e => setVentaForm(p => ({ ...p, lote: e.target.value }))} className="mt-1 h-9" />
              </div>
              <div>
                <label className="text-xs font-semibold">Costo Lote *</label>
                <Input required type="number" step="0.01" min={1} value={ventaForm.costo_lote} onChange={e => setVentaForm(p => ({ ...p, costo_lote: e.target.value }))} className="mt-1 h-9" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-semibold">Cuota Inicial (Monto)</label>
                <Input
                  type="number" step="0.01" min={0}
                  value={ventaForm.monto_inicial}
                  onChange={e => {
                    const mVal = e.target.value
                    const costo = parseFloat(ventaForm.costo_lote || 0)
                    const pct = costo > 0 && mVal !== '' ? ((parseFloat(mVal) / costo) * 100).toFixed(2) : ventaForm.pct_inicial
                    setVentaForm(p => ({ ...p, monto_inicial: mVal, pct_inicial: pct }))
                  }}
                  className="mt-1 h-9"
                />
              </div>
              <div>
                <label className="text-xs font-semibold">% Inicial</label>
                <Input
                  type="number" step="0.01" min={0} max={100}
                  value={ventaForm.pct_inicial}
                  onChange={e => {
                    const pVal = e.target.value
                    const costo = parseFloat(ventaForm.costo_lote || 0)
                    const mVal = costo > 0 && pVal !== '' ? ((costo * parseFloat(pVal)) / 100).toFixed(2) : ventaForm.monto_inicial
                    setVentaForm(p => ({ ...p, pct_inicial: pVal, monto_inicial: mVal }))
                  }}
                  className="mt-1 h-9"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setVentaModal(false)}>Cancelar</Button>
              <Button type="submit">Guardar Venta y Calcular</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
