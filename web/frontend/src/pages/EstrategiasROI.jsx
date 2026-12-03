import { useState, useEffect, useCallback } from 'react'
import { DollarSign, Plus, TrendingUp, Users, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import api from '@/lib/api'

const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre',
]

export default function EstrategiasROI() {
  const now = new Date()
  const [anio, setAnio] = useState(now.getFullYear())
  const [mes, setMes] = useState(now.getMonth() + 1)
  const [data, setData] = useState({ totales: {}, items: [] })
  const [fuentes, setFuentes] = useState([])
  const [showModal, setShowModal] = useState(false)
  const [form, setForm] = useState({ estrategia: '', fuente_id: '', moneda: 'PEN', monto_invertido: '', notas: '' })

  const loadData = useCallback(async () => {
    const res = await api.get('/api/estrategias-roi', { params: { anio, mes } })
    setData(res.data || { totales: {}, items: [] })
  }, [anio, mes])

  useEffect(() => {
    loadData()
  }, [loadData])

  useEffect(() => {
    api.get('/api/fuentes').then(r => setFuentes(Array.isArray(r.data) ? r.data : [])).catch(() => {})
  }, [])

  const handleSave = async (e) => {
    e.preventDefault()
    await api.post('/api/estrategias-roi/inversion', {
      anio,
      mes,
      estrategia: form.estrategia,
      fuente_id: form.fuente_id ? parseInt(form.fuente_id, 10) : null,
      moneda: form.moneda,
      monto_invertido: parseFloat(form.monto_invertido || 0),
      notas: form.notas,
    })
    setShowModal(false)
    setForm({ estrategia: '', fuente_id: '', moneda: 'PEN', monto_invertido: '', notas: '' })
    loadData()
  }

  const tot = data.totales || {}

  return (
    <div className="p-6 max-w-[1600px] mx-auto space-y-5">
      <div className="bg-white dark:bg-[#121a29] p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="p-2.5 rounded-xl bg-amber-50 text-amber-700 border border-amber-200">
            <TrendingUp size={22} />
          </span>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              ROI por Estrategia Comercial
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Compara inversión mensual por estrategia/fuente frente a leads captados, citas, separaciones y ventas cerradas.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select value={mes} onChange={e => setMes(parseInt(e.target.value, 10))} className="h-9 text-sm border rounded-md px-3 bg-white dark:bg-slate-900">
            {MESES.map((m, idx) => <option key={m} value={idx + 1}>{m}</option>)}
          </select>
          <Input type="number" value={anio} onChange={e => setAnio(parseInt(e.target.value || now.getFullYear(), 10))} className="w-24 h-9 text-sm" />
          <Button variant="outline" size="sm" onClick={loadData}><RefreshCw size={14} /></Button>
          <Button size="sm" onClick={() => setShowModal(true)}>
            <Plus size={14} className="mr-1" /> Registrar Inversión
          </Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {[
          { label: 'Inversión Total', val: `S/ ${Number(tot.inversion_total || 0).toLocaleString()}`, icon: DollarSign },
          { label: 'Leads Captados', val: tot.leads || 0, icon: Users },
          { label: 'Ventas Cerradas', val: tot.ventas || 0, icon: TrendingUp },
          { label: 'CPL Promedio', val: `S/ ${Number(tot.cpl_global || 0).toLocaleString()}`, icon: DollarSign },
          { label: 'ROI Global (%)', val: `${tot.roi_global_pct || 0}%`, icon: TrendingUp },
        ].map(k => (
          <div key={k.label} className="bg-white dark:bg-[#121a29] p-4 rounded-xl border border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500">{k.label}</p>
            <p className="text-xl font-bold mt-1">{k.val}</p>
          </div>
        ))}
      </div>

      <div className="bg-white dark:bg-[#121a29] rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 dark:bg-slate-900/70 text-xs uppercase text-slate-500 border-b">
            <tr>
              <th className="px-4 py-3">Estrategia / Fuente</th>
              <th className="px-4 py-3 text-right">Inversión</th>
              <th className="px-4 py-3 text-right">Leads</th>
              <th className="px-4 py-3 text-right">Citas</th>
              <th className="px-4 py-3 text-right">Separaciones</th>
              <th className="px-4 py-3 text-right">Ventas</th>
              <th className="px-4 py-3 text-right">CPL</th>
              <th className="px-4 py-3 text-right">CAC</th>
              <th className="px-4 py-3 text-right">ROI %</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {(data.items || []).map((r, idx) => (
              <tr key={idx} className="hover:bg-slate-50/60">
                <td className="px-4 py-3 font-semibold">{r.estrategia}</td>
                <td className="px-4 py-3 text-right font-medium">{r.moneda} {Number(r.monto_invertido).toLocaleString()}</td>
                <td className="px-4 py-3 text-right">{r.leads}</td>
                <td className="px-4 py-3 text-right">{r.citas}</td>
                <td className="px-4 py-3 text-right font-medium text-amber-700">{r.separaciones}</td>
                <td className="px-4 py-3 text-right font-bold text-emerald-700">{r.ventas}</td>
                <td className="px-4 py-3 text-right text-xs">{r.cpl > 0 ? `${r.moneda} ${r.cpl}` : '—'}</td>
                <td className="px-4 py-3 text-right text-xs">{r.cac > 0 ? `${r.moneda} ${r.cac}` : '—'}</td>
                <td className={`px-4 py-3 text-right font-bold ${r.roi_pct >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {r.monto_invertido > 0 ? `${r.roi_pct}%` : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-white dark:bg-[#121a29] rounded-2xl max-w-md w-full p-5 space-y-3 border shadow-xl">
            <h2 className="font-bold text-base border-b pb-2">Registrar Inversión ({MESES[mes - 1]} {anio})</h2>
            <div>
              <label className="text-xs font-semibold">Nombre de Estrategia / Fuente *</label>
              <Input required value={form.estrategia} onChange={e => setForm(p => ({ ...p, estrategia: e.target.value }))} placeholder="Ej: Facebook Ads, TikTok, Activación Mall..." className="mt-1 h-9" />
            </div>
            <div>
              <label className="text-xs font-semibold">Vincular a Fuente del Glosario</label>
              <select value={form.fuente_id} onChange={e => setForm(p => ({ ...p, fuente_id: e.target.value }))} className="w-full mt-1 h-9 text-sm border rounded-md px-2">
                <option value="">— Ninguna —</option>
                {fuentes.map(f => <option key={f.id} value={f.id}>{f.nombre}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-semibold">Moneda</label>
                <select value={form.moneda} onChange={e => setForm(p => ({ ...p, moneda: e.target.value }))} className="w-full mt-1 h-9 text-sm border rounded-md px-2">
                  <option value="PEN">PEN (S/)</option>
                  <option value="USD">USD (US$)</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold">Monto Invertido *</label>
                <Input required type="number" step="0.01" min={0} value={form.monto_invertido} onChange={e => setForm(p => ({ ...p, monto_invertido: e.target.value }))} className="mt-1 h-9" />
              </div>
            </div>
            <Input placeholder="Notas o campaña" value={form.notas} onChange={e => setForm(p => ({ ...p, notas: e.target.value }))} />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowModal(false)}>Cancelar</Button>
              <Button type="submit">Guardar Inversión</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
