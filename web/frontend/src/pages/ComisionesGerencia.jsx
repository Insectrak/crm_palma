import { useState, useEffect, useCallback } from 'react'
import { DollarSign, ShieldAlert, RefreshCw } from 'lucide-react'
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
  const [soloValidadas, setSoloValidadas] = useState(true)
  const [data, setData] = useState({ totales: {}, items: [], pendientes_legal: {} })
  const [error, setError] = useState('')

  const loadData = useCallback(async () => {
    setError('')
    try {
      const res = await api.get('/api/estrategias-roi/comisiones', {
        params: {
          anio,
          mes,
          pct_asesor: pctAsesor,
          pct_segunda_voz: pctSegundaVoz,
          pct_supervisor: pctSupervisor,
          solo_validadas: soloValidadas,
        },
      })
      setData(res.data || { totales: {}, items: [], pendientes_legal: {} })
    } catch (e) {
      setError(e?.response?.data?.detail || 'Acceso restringido a Gerencia')
    }
  }, [anio, mes, pctAsesor, pctSegundaVoz, pctSupervisor, soloValidadas])

  useEffect(() => {
    loadData()
  }, [loadData])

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
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">Dashboard Gerencial de Comisiones</h1>
              <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">Acceso Restringido</span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Cálculo consolidado de volumen vendido y comisiones estimadas para Gerencia Comercial y Administración.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select value={mes} onChange={e => setMes(parseInt(e.target.value, 10))} className="h-9 text-sm border rounded-md px-3 bg-white dark:bg-slate-900">
            {MESES.map((m, idx) => <option key={m} value={idx + 1}>{m}</option>)}
          </select>
          <Input type="number" value={anio} onChange={e => setAnio(parseInt(e.target.value || now.getFullYear(), 10))} className="w-24 h-9 text-sm" />
          <div className="flex items-center gap-1 text-xs">
            <span>% Autónomo:</span>
            <Input type="number" step="0.1" value={pctAsesor} onChange={e => setPctAsesor(parseFloat(e.target.value || 0))} className="w-16 h-9 text-sm" />
          </div>
          <div className="flex items-center gap-1 text-xs">
            <span>% 2da Voz:</span>
            <Input type="number" step="0.1" value={pctSegundaVoz} onChange={e => setPctSegundaVoz(parseFloat(e.target.value || 0))} className="w-16 h-9 text-sm" />
          </div>
          <div className="flex items-center gap-1 text-xs">
            <span>% Sup:</span>
            <Input type="number" step="0.1" value={pctSupervisor} onChange={e => setPctSupervisor(parseFloat(e.target.value || 0))} className="w-16 h-9 text-sm" />
          </div>
          <label className="flex items-center gap-1.5 text-xs bg-slate-50 border rounded-md px-2.5 h-9 cursor-pointer">
            <input type="checkbox" checked={soloValidadas} onChange={e => setSoloValidadas(e.target.checked)} />
            Solo validadas por Legal
          </label>
          <Button variant="outline" size="sm" onClick={loadData}><RefreshCw size={14} /></Button>
        </div>
      </div>

      {soloValidadas && (data.pendientes_legal?.cantidad || 0) > 0 && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex flex-wrap items-center justify-between gap-2">
          <span>
            Hay <b>{data.pendientes_legal.cantidad}</b> cierre(s) (S/ {Number(data.pendientes_legal.volumen || 0).toLocaleString()}) esperando aprobación de Legal antes de comisionar.
          </span>
          <button type="button" onClick={() => setSoloValidadas(false)} className="font-bold underline cursor-pointer">
            Ver todos sin filtrar
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2 text-sm">
          <ShieldAlert size={18} /> {error}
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
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 dark:bg-slate-900/70 text-xs uppercase text-slate-500 border-b">
            <tr>
              <th className="px-4 py-3">Asesor</th>
              <th className="px-4 py-3 text-right">Separaciones</th>
              <th className="px-4 py-3 text-right">Cierres Autónomos</th>
              <th className="px-4 py-3 text-right">Cierres 2da Voz</th>
              <th className="px-4 py-3 text-right">Volumen Ventas</th>
              <th className="px-4 py-3 text-right">Comisión Asesor</th>
              <th className="px-4 py-3 text-right">Comisión Sup. ({pctSupervisor}%)</th>
              <th className="px-4 py-3 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {(data.items || []).map(it => (
              <tr key={it.asesor} className="hover:bg-slate-50/60">
                <td className="px-4 py-3 font-semibold">{it.asesor}</td>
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
    </div>
  )
}
