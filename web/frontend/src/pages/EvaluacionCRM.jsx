import { useState, useEffect, useCallback } from 'react'
import { Award, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import api from '@/lib/api'

const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre',
]

export default function EvaluacionCRM() {
  const now = new Date()
  const [anio, setAnio] = useState(now.getFullYear())
  const [mes, setMes] = useState(now.getMonth() + 1)
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.get('/api/estrategias-roi/evaluacion-crm', { params: { anio, mes } })
      setItems(res.data?.items || [])
    } finally {
      setLoading(false)
    }
  }, [anio, mes])

  useEffect(() => {
    loadData()
  }, [loadData])

  return (
    <div className="p-6 max-w-[1600px] mx-auto space-y-5">
      <div className="bg-white dark:bg-[#121a29] p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="p-2.5 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200">
            <Award size={22} />
          </span>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              Evaluación Mensual de Desempeño (95% Uso del CRM)
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Scorecard objetivo ponderado: Gestión/Contactos (25%) + SLA 15-30m (20%) + Ficha Completa (20%) + Citas al día (15%) + Documentos (15%) = 95 pts.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select value={mes} onChange={e => setMes(parseInt(e.target.value, 10))} className="h-9 text-sm border rounded-md px-3 bg-white dark:bg-slate-900">
            {MESES.map((m, idx) => <option key={m} value={idx + 1}>{m}</option>)}
          </select>
          <Input type="number" value={anio} onChange={e => setAnio(parseInt(e.target.value || now.getFullYear(), 10))} className="w-24 h-9 text-sm" />
          <Button variant="outline" size="sm" onClick={loadData}><RefreshCw size={14} /></Button>
        </div>
      </div>

      <div className="bg-white dark:bg-[#121a29] rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 dark:bg-slate-900/70 text-xs uppercase text-slate-500 border-b">
            <tr>
              <th className="px-4 py-3">Asesor</th>
              <th className="px-4 py-3 text-right">Leads Mes</th>
              <th className="px-4 py-3 text-right">% Gestión (25 pts)</th>
              <th className="px-4 py-3 text-right">% SLA (20 pts)</th>
              <th className="px-4 py-3 text-right">% Ficha Técnica (20 pts)</th>
              <th className="px-4 py-3 text-right">% Citas al día (15 pts)</th>
              <th className="px-4 py-3 text-right">% Docs (15 pts)</th>
              <th className="px-4 py-3 text-right">Nota Uso CRM / 95</th>
              <th className="px-4 py-3">Nivel</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <tr><td colSpan={9} className="px-4 py-8 text-center text-slate-400">Calculando scorecard...</td></tr>
            ) : items.map(it => {
              const lvlCls = it.score_uso_crm_95 >= 82
                ? 'bg-emerald-100 text-emerald-800'
                : (it.score_uso_crm_95 >= 65 ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800')
              return (
                <tr key={it.asesor_id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3 font-semibold">{it.asesor_nombre}</td>
                  <td className="px-4 py-3 text-right">{it.leads_asignados}</td>
                  <td className="px-4 py-3 text-right">{it.pct_gestion}% ({it.desglose_95.gestion_25})</td>
                  <td className="px-4 py-3 text-right">{it.pct_sla}% ({it.desglose_95.sla_20})</td>
                  <td className="px-4 py-3 text-right">{it.pct_ficha}% ({it.desglose_95.ficha_20})</td>
                  <td className="px-4 py-3 text-right">{it.pct_citas_al_dia}% ({it.desglose_95.citas_15})</td>
                  <td className="px-4 py-3 text-right">{it.pct_expedientes_docs}% ({it.desglose_95.documentos_15})</td>
                  <td className="px-4 py-3 text-right font-extrabold text-indigo-700">{it.score_uso_crm_95} / 95</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 text-xs font-semibold rounded-full ${lvlCls}`}>{it.nivel}</span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
