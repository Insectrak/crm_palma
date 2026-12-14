import { useState, useEffect, useCallback } from 'react'
import { Award, RefreshCw, Star } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import useAuthStore from '@/store/authStore'
import api from '@/lib/api'

const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre',
]

export default function EvaluacionCRM() {
  const { user } = useAuthStore()
  const canEvaluate = user?.role === 'admin' || user?.role === 'supervisor'
  const now = new Date()
  const [anio, setAnio] = useState(now.getFullYear())
  const [mes, setMes] = useState(now.getMonth() + 1)
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [evalTarget, setEvalTarget] = useState(null)
  const [notaSup, setNotaSup] = useState(5)
  const [comentarios, setComentarios] = useState('')
  const [saving, setSaving] = useState(false)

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

  const openEvalModal = (it) => {
    setEvalTarget(it)
    setNotaSup(it.nota_supervisor_5 ?? 5)
    setComentarios(it.comentarios || '')
  }

  const handleSaveEval = async (e) => {
    e.preventDefault()
    if (!evalTarget) return
    setSaving(true)
    try {
      await api.post('/api/estrategias-roi/evaluacion-crm/supervisor', {
        anio,
        mes,
        asesor_id: evalTarget.asesor_id,
        nota_supervisor_5: Number(notaSup),
        comentarios,
      })
      setEvalTarget(null)
      await loadData()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="p-3 sm:p-6 max-w-[1600px] mx-auto space-y-5">
      <div className="bg-white dark:bg-[#121a29] p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="p-2.5 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200">
            <Award size={22} />
          </span>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              Gestión de Asesores CRM
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Vista rápida de uso del sistema y cifras clave por asesor: Gestión/Contactos (25%) + SLA 15-30m (20%) + Ficha Completa (20%) + Citas al día (15%) + Documentos (15%) = 95 pts + Supervisión (5 pts).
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
              <th className="px-4 py-3 text-right">Nota Sup. / 5</th>
              <th className="px-4 py-3 text-right">Total / 100</th>
              <th className="px-4 py-3">Nivel</th>
              {canEvaluate && <th className="px-4 py-3 text-right">Evaluar</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <tr><td colSpan={canEvaluate ? 12 : 11} className="px-4 py-8 text-center text-slate-400">Calculando scorecard...</td></tr>
            ) : items.map(it => {
              const total = it.score_total_100 ?? it.score_uso_crm_95
              const lvlCls = total >= 85
                ? 'bg-emerald-100 text-emerald-800'
                : (total >= 68 ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800')
              return (
                <tr key={it.asesor_id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3 font-semibold">
                    <div>{it.asesor_nombre}</div>
                    {it.comentarios && <div className="text-[11px] font-normal text-slate-500 mt-0.5">{it.comentarios}</div>}
                  </td>
                  <td className="px-4 py-3 text-right">{it.leads_asignados}</td>
                  <td className="px-4 py-3 text-right">{it.pct_gestion}% ({it.desglose_95.gestion_25})</td>
                  <td className="px-4 py-3 text-right">{it.pct_sla}% ({it.desglose_95.sla_20})</td>
                  <td className="px-4 py-3 text-right">{it.pct_ficha}% ({it.desglose_95.ficha_20})</td>
                  <td className="px-4 py-3 text-right">{it.pct_citas_al_dia}% ({it.desglose_95.citas_15})</td>
                  <td className="px-4 py-3 text-right">{it.pct_expedientes_docs}% ({it.desglose_95.documentos_15})</td>
                  <td className="px-4 py-3 text-right font-bold text-indigo-700">{it.score_uso_crm_95} / 95</td>
                  <td className="px-4 py-3 text-right font-semibold text-amber-700">
                    {it.nota_supervisor_5 !== null && it.nota_supervisor_5 !== undefined ? `${it.nota_supervisor_5} / 5` : 'Pend.'}
                  </td>
                  <td className="px-4 py-3 text-right font-extrabold text-emerald-700">{total} / 100</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 text-xs font-semibold rounded-full ${lvlCls}`}>{it.nivel}</span>
                  </td>
                  {canEvaluate && (
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" variant="outline" onClick={() => openEvalModal(it)}>
                        <Star size={12} className="mr-1" /> Evaluar 5%
                      </Button>
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {evalTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveEval} className="bg-white dark:bg-[#121a29] rounded-2xl max-w-md w-full p-5 space-y-3 border shadow-xl">
            <h2 className="font-bold text-base border-b pb-2">Evaluación Cualitativa (5%) · {evalTarget.asesor_nombre}</h2>
            <p className="text-xs text-slate-500">
              Nota automática CRM (95%): <b>{evalTarget.score_uso_crm_95} / 95 pts</b>
            </p>
            <div>
              <label className="text-xs font-semibold block mb-1">Nota Supervisor / Jefatura (0 a 5 pts)</label>
              <Input type="number" min={0} max={5} step="0.5" required value={notaSup} onChange={e => setNotaSup(e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Comentarios de Auditoría / Feedback</label>
              <textarea
                rows={3}
                value={comentarios}
                onChange={e => setComentarios(e.target.value)}
                placeholder="Observaciones de desempeño, puntualidad, cierre..."
                className="w-full text-sm border rounded-md p-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setEvalTarget(null)}>Cancelar</Button>
              <Button type="submit" disabled={saving}>{saving ? 'Guardando...' : 'Guardar Evaluación'}</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
