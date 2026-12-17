import { useState, useEffect, useCallback } from 'react'
import { Bell, Server, Plus, Trash2, RefreshCw, CheckCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import api from '@/lib/api'

export function SlaConfigPanel() {
  const [cfg, setCfg] = useState({
    alerta_inmediata_habilitada: true,
    min_30m: 30,
    min_2h: 120,
    horas_24h: 24,
    separacion_vigencia_dias: 7,
  })
  const [savedMsg, setSavedMsg] = useState('')

  useEffect(() => {
    api.get('/api/settings/sla').then(r => setCfg(r.data)).catch(() => {})
  }, [])

  const handleSave = async (e) => {
    e.preventDefault()
    await api.put('/api/settings/sla', cfg)
    setSavedMsg('Reglas de SLA escalonadas y vigencia de separación guardadas.')
    setTimeout(() => setSavedMsg(''), 3000)
  }

  return (
    <div className="bg-white dark:bg-[#121a29] rounded-2xl border p-5 max-w-2xl space-y-4">
      <div className="flex items-center gap-2 border-b pb-3">
        <Bell size={18} className="text-indigo-600" />
        <h2 className="font-bold text-base">Sistema de Alertas Escalonadas (SLA) y Separaciones</h2>
      </div>
      <form onSubmit={handleSave} className="space-y-4 text-sm">
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(cfg.alerta_inmediata_habilitada)}
            onChange={e => setCfg(p => ({ ...p, alerta_inmediata_habilitada: e.target.checked }))}
          />
          <span><b>Alerta 1 (Inmediata):</b> Notificar a Asesor y Supervisor al ingresar un nuevo lead</span>
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-semibold">Alerta 2 (min hábiles — Asesor + Supervisor)</label>
            <Input type="number" min={5} value={cfg.min_30m} onChange={e => setCfg(p => ({ ...p, min_30m: parseInt(e.target.value || '30', 10) }))} className="mt-1 h-9" />
          </div>
          <div>
            <label className="text-xs font-semibold">Alerta 3 (min hábiles — Solo Supervisor)</label>
            <Input type="number" min={30} value={cfg.min_2h} onChange={e => setCfg(p => ({ ...p, min_2h: parseInt(e.target.value || '120', 10) }))} className="mt-1 h-9" />
          </div>
          <div>
            <label className="text-xs font-semibold">Alerta 4 (horas sin gestión — Solo Supervisor)</label>
            <Input type="number" min={1} value={cfg.horas_24h} onChange={e => setCfg(p => ({ ...p, horas_24h: parseInt(e.target.value || '24', 10) }))} className="mt-1 h-9" />
          </div>
          <div>
            <label className="text-xs font-semibold">Vigencia automática de Separación (días)</label>
            <Input type="number" min={1} max={60} value={cfg.separacion_vigencia_dias} onChange={e => setCfg(p => ({ ...p, separacion_vigencia_dias: parseInt(e.target.value || '7', 10) }))} className="mt-1 h-9" />
          </div>
        </div>
        {savedMsg && <div className="p-2.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-1.5"><CheckCircle size={14} /> {savedMsg}</div>}
        <Button type="submit" size="sm">Guardar Reglas SLA</Button>
      </form>
    </div>
  )
}

export function InnosoftConfigPanel() {
  const [cfg, setCfg] = useState({ enabled: false, base_url: '', api_key: '', company_code: '', auto_sync_on_legal_approve: false })
  const [logs, setLogs] = useState([])
  const [msg, setMsg] = useState('')

  const loadAll = useCallback(async () => {
    const [cRes, lRes] = await Promise.all([
      api.get('/api/integraciones-erp/innosoft/config'),
      api.get('/api/integraciones-erp/innosoft/logs'),
    ])
    if (cRes.data) setCfg(cRes.data)
    setLogs(lRes.data?.items || [])
  }, [])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const handleSave = async (e) => {
    e.preventDefault()
    await api.put('/api/integraciones-erp/innosoft/config', cfg)
    setMsg('Configuración Innosoft guardada.')
    loadAll()
  }

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="bg-white dark:bg-[#121a29] rounded-2xl border p-5 space-y-4">
        <div className="flex items-center gap-2 border-b pb-3">
          <Server size={18} className="text-indigo-600" />
          <h2 className="font-bold text-base">Conector Administrativo / Contable Innosoft ERP</h2>
        </div>
        <form onSubmit={handleSave} autoComplete="off" className="space-y-3 text-sm">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={Boolean(cfg.enabled)} onChange={e => setCfg(p => ({ ...p, enabled: e.target.checked }))} />
            <span>Habilitar envío hacia API de Innosoft</span>
          </label>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Input name="innosoft_base_url" autoComplete="off" placeholder="URL Base Innosoft (https://...)" value={cfg.base_url} onChange={e => setCfg(p => ({ ...p, base_url: e.target.value }))} />
            <Input name="innosoft_company_code" autoComplete="off" placeholder="Código Empresa" value={cfg.company_code} onChange={e => setCfg(p => ({ ...p, company_code: e.target.value }))} />
            <Input name="innosoft_api_key" type="password" autoComplete="new-password" placeholder="API Key / Token" value={cfg.api_key} onChange={e => setCfg(p => ({ ...p, api_key: e.target.value }))} />
          </div>
          {msg && <div className="p-2 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">{msg}</div>}
          <Button type="submit" size="sm">Guardar Conector</Button>
        </form>
      </div>

      <div className="bg-white dark:bg-[#121a29] rounded-2xl border p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm">Historial de Sincronizaciones Innosoft</h3>
          <Button size="sm" variant="outline" onClick={loadAll}><RefreshCw size={13} /></Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b">
              <tr>
                <th className="px-3 py-2">Fecha</th>
                <th className="px-3 py-2">Lead</th>
                <th className="px-3 py-2">Estado</th>
                <th className="px-3 py-2">Detalle</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {logs.length === 0 ? (
                <tr><td colSpan={4} className="px-3 py-4 text-center text-slate-400">Sin envíos registrados aún.</td></tr>
              ) : logs.map(l => (
                <tr key={l.id}>
                  <td className="px-3 py-2">{String(l.created_at).slice(0, 16)}</td>
                  <td className="px-3 py-2">#{l.lead_id}</td>
                  <td className="px-3 py-2 uppercase font-bold">{l.estado}</td>
                  <td className="px-3 py-2 max-w-md truncate">{l.response_body}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

export function FuenteAliasesBox({ fuentes = [] }) {
  const [aliases, setAliases] = useState([])
  const [alias, setAlias] = useState('')
  const [fuenteId, setFuenteId] = useState('')

  const load = useCallback(async () => {
    const res = await api.get('/api/fuentes/aliases')
    setAliases(Array.isArray(res.data) ? res.data : [])
  }, [])

  useEffect(() => { load().catch(() => {}) }, [load])

  const handleAdd = async (e) => {
    e.preventDefault()
    if (!alias.trim() || !fuenteId) return
    await api.post('/api/fuentes/aliases', { alias: alias.trim(), fuente_id: parseInt(fuenteId, 10) })
    setAlias('')
    load()
  }

  return (
    <div className="mt-6 pt-5 border-t space-y-3">
      <div>
        <h3 className="text-sm font-bold">Glosario Aprobado: Alias Anti-Duplicados</h3>
        <p className="text-xs text-slate-500">
          Cualquier variación entrante por webhook/campaña (ej: &quot;Con Rede&quot;, &quot;Con_red&quot;) se mapeará automáticamente a una fuente oficial del glosario.
        </p>
      </div>
      <form onSubmit={handleAdd} className="flex flex-wrap gap-2">
        <Input value={alias} onChange={e => setAlias(e.target.value)} placeholder="Variación / alias detectado..." className="w-60 h-9 text-sm" />
        <select value={fuenteId} onChange={e => setFuenteId(e.target.value)} className="h-9 text-sm border rounded-md px-2 bg-white">
          <option value="">Fuente canónica...</option>
          {fuentes.map(f => <option key={f.id} value={f.id}>{f.nombre}</option>)}
        </select>
        <Button type="submit" size="sm"><Plus size={14} className="mr-1" /> Mapear Alias</Button>
      </form>
      <div className="flex flex-wrap gap-2">
        {aliases.map(a => (
          <span key={a.id} className="inline-flex items-center gap-1.5 text-xs bg-slate-100 border rounded-full px-3 py-1">
            <b>{a.alias}</b> → {a.fuente_nombre}
            <button type="button" onClick={async () => { await api.delete(`/api/fuentes/aliases/${a.id}`); load() }} className="text-rose-500 hover:text-rose-700">
              <Trash2 size={11} />
            </button>
          </span>
        ))}
      </div>
    </div>
  )
}
