import { useState, useEffect, useCallback } from 'react'
import { DollarSign, Plus, TrendingUp, Users, RefreshCw, Pencil, Zap, Wallet, Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import useAuthStore from '@/store/authStore'
import api from '@/lib/api'

const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre',
]

export default function EstrategiasROI() {
  const { user } = useAuthStore()
  const isAdmin = user?.role === 'admin' || user?.permissions?._all === true
  const now = new Date()
  const [anio, setAnio] = useState(now.getFullYear())
  const [mes, setMes] = useState(now.getMonth() + 1)
  const [data, setData] = useState({ totales: {}, items: [] })
  const [fuentes, setFuentes] = useState([])
  const [showModal, setShowModal] = useState(false)
  const [editingRow, setEditingRow] = useState(null)
  const [syncingAds, setSyncingAds] = useState(false)
  const [saving, setSaving] = useState(false)
  const [banner, setBanner] = useState(null) // { type, text }

  const [form, setForm] = useState({
    estrategia: '',
    fuente_id: '',
    moneda: 'PEN',
    monto_invertido: '',
    ingreso_manual: '',
    separaciones_manual: '',
    ventas_manual: '',
    notas: '',
  })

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

  const openCreateModal = () => {
    setEditingRow(null)
    setForm({
      estrategia: '',
      fuente_id: '',
      moneda: 'PEN',
      monto_invertido: '',
      ingreso_manual: '',
      separaciones_manual: '',
      ventas_manual: '',
      notas: '',
    })
    setShowModal(true)
  }

  const openEditRowModal = (row) => {
    setEditingRow(row)
    setForm({
      estrategia: row.estrategia || '',
      fuente_id: row.fuente_id ? String(row.fuente_id) : '',
      moneda: row.moneda || 'PEN',
      monto_invertido: row.monto_invertido != null ? String(row.monto_invertido) : '0',
      ingreso_manual: row.ingreso_manual != null ? String(row.ingreso_manual) : '',
      separaciones_manual: row.separaciones_manual != null ? String(row.separaciones_manual) : '',
      ventas_manual: row.ventas_manual != null ? String(row.ventas_manual) : '',
      notas: row.notas || '',
    })
    setShowModal(true)
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setSaving(true)
    setBanner(null)
    try {
      await api.post('/api/estrategias-roi/inversion', {
        anio,
        mes,
        estrategia: form.estrategia,
        fuente_id: form.fuente_id ? parseInt(form.fuente_id, 10) : null,
        moneda: form.moneda,
        monto_invertido: parseFloat(form.monto_invertido || 0),
        ingreso_manual: form.ingreso_manual !== '' ? parseFloat(form.ingreso_manual) : null,
        separaciones_manual: form.separaciones_manual !== '' ? parseInt(form.separaciones_manual, 10) : null,
        ventas_manual: form.ventas_manual !== '' ? parseInt(form.ventas_manual, 10) : null,
        notas: form.notas || null,
      })
      setShowModal(false)
      setBanner({ type: 'ok', text: `Datos guardados para "${form.estrategia}".` })
      loadData()
    } catch (err) {
      setBanner({ type: 'err', text: err?.response?.data?.detail || 'No se pudo guardar la inversión' })
    } finally {
      setSaving(false)
    }
  }

  const handleSyncAds = async () => {
    setSyncingAds(true)
    setBanner(null)
    try {
      const res = await api.post('/api/estrategias-roi/sync-ads', { anio, mes })
      const synced = res.data?.synced || []
      const warnings = res.data?.warnings || []
      if (synced.length > 0) {
        const desc = synced.map(s => `${s.plataforma} (${s.estrategia}): S/ ${Number(s.spend).toLocaleString()}`).join(' · ')
        setBanner({ type: 'ok', text: `Gasto importado desde Ads: ${desc}${warnings.length ? ` (${warnings.join(' | ')})` : ''}` })
      } else {
        setBanner({ type: 'warn', text: warnings.join(' ') || 'No se encontró gasto en Meta/TikTok para este período.' })
      }
      loadData()
    } catch (err) {
      setBanner({ type: 'err', text: err?.response?.data?.detail || 'Error al sincronizar gasto desde Ads' })
    } finally {
      setSyncingAds(false)
    }
  }

  const tot = data.totales || {}

  return (
    <div className="p-6 max-w-[1600px] mx-auto space-y-5">
      <div className="bg-white dark:bg-[#121a29] p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="p-2.5 rounded-xl bg-amber-50 text-amber-700 border border-amber-200">
            <TrendingUp size={22} />
          </span>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                ROI y Estrategias
              </h1>
              {!isAdmin && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                  <Lock size={10} /> Solo lectura (edición exclusiva Admin)
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Registro de presupuesto invertido por canal/fuente (Widu FB/IG, Conrede, Olimpiada Las Bambas, etc.) y cruce automático con leads, citas, separaciones y ventas.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select value={mes} onChange={e => setMes(parseInt(e.target.value, 10))} className="h-9 text-sm border rounded-md px-3 bg-white dark:bg-slate-900">
            {MESES.map((m, idx) => <option key={m} value={idx + 1}>{m}</option>)}
          </select>
          <Input type="number" value={anio} onChange={e => setAnio(parseInt(e.target.value || now.getFullYear(), 10))} className="w-24 h-9 text-sm" />
          <Button variant="outline" size="sm" onClick={loadData} title="Actualizar"><RefreshCw size={14} /></Button>
          {isAdmin && (
            <>
              <Button variant="outline" size="sm" onClick={handleSyncAds} disabled={syncingAds}>
                <Zap size={14} className="mr-1 text-indigo-600" />
                {syncingAds ? 'Sincronizando...' : 'Traer gasto Ads'}
              </Button>
              <Button size="sm" onClick={openCreateModal}>
                <Plus size={14} className="mr-1" /> Registrar Inversión
              </Button>
            </>
          )}
        </div>
      </div>

      {banner && (
        <div className={`p-3 rounded-xl border text-xs font-medium ${
          banner.type === 'ok'
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
            : banner.type === 'warn'
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
        }`}>
          {banner.text}
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        {[
          { label: 'Inversión Total', val: `S/ ${Number(tot.inversion_total || 0).toLocaleString()}`, icon: DollarSign },
          { label: 'Ingresos Generados', val: `S/ ${Number(tot.ingreso_total || 0).toLocaleString()}`, icon: Wallet },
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
              <th className="px-4 py-3 text-right">Ingresos</th>
              <th className="px-4 py-3 text-right">Leads</th>
              <th className="px-4 py-3 text-right">Citas</th>
              <th className="px-4 py-3 text-right">Separaciones</th>
              <th className="px-4 py-3 text-right">Ventas</th>
              <th className="px-4 py-3 text-right">CPL</th>
              <th className="px-4 py-3 text-right">CAC</th>
              <th className="px-4 py-3 text-right">ROI %</th>
              {isAdmin && <th className="px-4 py-3 text-right">Editar</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {(data.items || []).map((r, idx) => (
              <tr key={idx} className="hover:bg-slate-50/60">
                <td className="px-4 py-3">
                  <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                    <span>{r.estrategia}</span>
                    {r.fuente_nombre && r.fuente_nombre.toLowerCase() !== (r.estrategia || '').toLowerCase() && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                        Fuente: {r.fuente_nombre}
                      </span>
                    )}
                    {r.origen_inversion === 'ads_sync' && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                        Ads
                      </span>
                    )}
                  </div>
                  {r.notas && <div className="text-[11px] text-slate-400 truncate max-w-[200px]">{r.notas}</div>}
                </td>
                <td className="px-4 py-3 text-right font-medium">{r.moneda} {Number(r.monto_invertido).toLocaleString()}</td>
                <td className="px-4 py-3 text-right">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    {r.moneda} {Number(r.ingreso_total || 0).toLocaleString()}
                  </div>
                  {r.es_ingreso_manual ? (
                    <span className="text-[10px] text-indigo-600 font-medium">Manual</span>
                  ) : (
                    r.ingreso_crm > 0 && <span className="text-[10px] text-emerald-600">CRM auto</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right">{r.leads}</td>
                <td className="px-4 py-3 text-right">{r.citas}</td>
                <td className="px-4 py-3 text-right font-medium text-amber-700">{r.separaciones}</td>
                <td className="px-4 py-3 text-right font-bold text-emerald-700">{r.ventas}</td>
                <td className="px-4 py-3 text-right text-xs">{r.cpl > 0 ? `${r.moneda} ${r.cpl}` : '—'}</td>
                <td className="px-4 py-3 text-right text-xs">{r.cac > 0 ? `${r.moneda} ${r.cac}` : '—'}</td>
                <td className={`px-4 py-3 text-right font-bold ${r.roi_pct >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {r.monto_invertido > 0 ? `${r.roi_pct}%` : '—'}
                </td>
                {isAdmin && (
                  <td className="px-4 py-3 text-right">
                    <Button size="sm" variant="outline" onClick={() => openEditRowModal(r)} className="h-7 px-2 text-xs">
                      <Pencil size={12} className="mr-1" /> Editar
                    </Button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-white dark:bg-[#121a29] rounded-2xl max-w-md w-full p-5 space-y-3 border shadow-xl">
            <h2 className="font-bold text-base border-b pb-2">
              {editingRow ? `Editar "${editingRow.estrategia}" (${MESES[mes - 1]} ${anio})` : `Registrar Inversión (${MESES[mes - 1]} ${anio})`}
            </h2>
            <div>
              <label className="text-xs font-semibold">Nombre de Estrategia / Fuente *</label>
              <Input
                required
                list="roi-estrategias-list"
                value={form.estrategia}
                readOnly={Boolean(editingRow)}
                onChange={e => setForm(p => ({ ...p, estrategia: e.target.value }))}
                placeholder="Ej: fb, ig, OFICINA, TikTok..."
                className="mt-1 h-9"
              />
              <datalist id="roi-estrategias-list">
                {fuentes.map(f => <option key={f.id} value={f.nombre} />)}
              </datalist>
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
            <div>
              <label className="text-xs font-semibold">
                Ingreso / Valor Generado (override opcional)
              </label>
              <Input
                type="number"
                step="0.01"
                min={0}
                value={form.ingreso_manual}
                onChange={e => setForm(p => ({ ...p, ingreso_manual: e.target.value }))}
                placeholder={editingRow ? `Auto CRM: S/ ${Number(editingRow.ingreso_crm || 0).toLocaleString()} (dejar vacío para usar CRM)` : 'Dejar vacío para usar automático CRM'}
                className="mt-1 h-9"
              />
              <p className="text-[11px] text-slate-400 mt-0.5">
                Si aún no hay montos cargados en Cierres/Separaciones, ingresa aquí el valor de ventas/separaciones para calcular el ROI %.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-semibold">Separaciones (opcional)</label>
                <Input
                  type="number"
                  min={0}
                  value={form.separaciones_manual}
                  onChange={e => setForm(p => ({ ...p, separaciones_manual: e.target.value }))}
                  placeholder={editingRow ? `Auto: ${editingRow.separaciones}` : 'Auto CRM'}
                  className="mt-1 h-9"
                />
              </div>
              <div>
                <label className="text-xs font-semibold">Ventas (opcional)</label>
                <Input
                  type="number"
                  min={0}
                  value={form.ventas_manual}
                  onChange={e => setForm(p => ({ ...p, ventas_manual: e.target.value }))}
                  placeholder={editingRow ? `Auto: ${editingRow.ventas}` : 'Auto CRM'}
                  className="mt-1 h-9"
                />
              </div>
            </div>
            <Input placeholder="Notas o campaña" value={form.notas} onChange={e => setForm(p => ({ ...p, notas: e.target.value }))} />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowModal(false)}>Cancelar</Button>
              <Button type="submit" disabled={saving}>{saving ? 'Guardando...' : 'Guardar Cambios'}</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
