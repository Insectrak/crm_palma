import { useState, useEffect, useCallback } from 'react'
import { KeyRound, Plus, Copy, Check, RefreshCw, Power, Trash2, Terminal, Activity, Shield } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import api from '@/lib/api'

const SCOPE_OPTIONS = [
  { id: 'leads:read', label: 'Leer leads y catálogos (JSON)' },
  { id: 'leads:export', label: 'Exportar leads (.xlsx)' },
  { id: 'leads:history', label: 'Historial de cambios de estado' },
]

export default function ReadApiKeysPanel() {
  const [keys, setKeys] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [secretData, setSecretData] = useState(null) // { nombre, api_key_plain }
  const [copied, setCopied] = useState(false)
  const [logsKey, setLogsKey] = useState(null)
  const [logs, setLogs] = useState([])
  const [showDocs, setShowDocs] = useState(false)
  const [error, setError] = useState('')

  const [form, setForm] = useState({
    nombre: '',
    descripcion: '',
    scopes: ['leads:read', 'leads:export', 'leads:history'],
    rate_limit_per_minute: 60,
    ip_whitelist_raw: '',
  })

  const loadKeys = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.get('/api/admin/read-api-keys')
      setKeys(Array.isArray(res.data) ? res.data : [])
    } catch (e) {
      setError(e?.response?.data?.detail || 'No se pudieron cargar las llaves')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadKeys()
  }, [loadKeys])

  const toggleScope = (scopeId) => {
    setForm(prev => {
      const has = prev.scopes.includes(scopeId)
      const next = has ? prev.scopes.filter(s => s !== scopeId) : [...prev.scopes, scopeId]
      return { ...prev, scopes: next }
    })
  }

  const handleCreate = async (e) => {
    e.preventDefault()
    setError('')
    try {
      const wl = form.ip_whitelist_raw
        .split(',')
        .map(s => s.trim())
        .filter(Boolean)
      const res = await api.post('/api/admin/read-api-keys', {
        nombre: form.nombre,
        descripcion: form.descripcion || null,
        scopes: form.scopes,
        rate_limit_per_minute: parseInt(form.rate_limit_per_minute || '60', 10),
        ip_whitelist: wl.length > 0 ? wl : null,
      })
      setShowModal(false)
      setForm({
        nombre: '',
        descripcion: '',
        scopes: ['leads:read', 'leads:export', 'leads:history'],
        rate_limit_per_minute: 60,
        ip_whitelist_raw: '',
      })
      setSecretData(res.data)
      loadKeys()
    } catch (err) {
      setError(err?.response?.data?.detail || 'No se pudo crear la llave')
    }
  }

  const handleRegenerate = async (k) => {
    if (!window.confirm(`¿Regenerar la llave "${k.nombre}"? La llave anterior dejará de funcionar de inmediato.`)) return
    const res = await api.post(`/api/admin/read-api-keys/${k.id}/regenerate`)
    setSecretData(res.data)
    loadKeys()
  }

  const handleToggleActive = async (k) => {
    if (k.activo) {
      await api.post(`/api/admin/read-api-keys/${k.id}/revoke`)
    } else {
      await api.patch(`/api/admin/read-api-keys/${k.id}`, { activo: true })
    }
    loadKeys()
  }

  const handleDelete = async (k) => {
    if (!window.confirm(`¿Eliminar definitivamente la llave "${k.nombre}"?`)) return
    await api.delete(`/api/admin/read-api-keys/${k.id}`)
    loadKeys()
  }

  const openLogs = async (k) => {
    setLogsKey(k)
    const res = await api.get(`/api/admin/read-api-keys/${k.id}/logs`)
    setLogs(res.data?.items || [])
  }

  const baseUrl = window.location.origin

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-500">
          Genera llaves <code className="bg-slate-100 px-1.5 py-0.5 rounded">X-Api-Key: ro_...</code> exclusivas para lectura de leads, exportación Excel e historial de estados (sin acceso a escritura).
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowDocs(v => !v)}>
            <Terminal size={14} className="mr-1.5" /> {showDocs ? 'Ocultar Ejemplos' : 'Ver Endpoints / cURL'}
          </Button>
          <Button variant="outline" size="sm" onClick={loadKeys}>
            <RefreshCw size={14} />
          </Button>
          <Button size="sm" onClick={() => setShowModal(true)}>
            <Plus size={14} className="mr-1.5" /> Nueva API Key Lectura
          </Button>
        </div>
      </div>

      {showDocs && (
        <Card className="border-indigo-200 bg-slate-950 text-slate-100">
          <CardContent className="p-4 text-xs font-mono space-y-2 overflow-x-auto">
            <div className="text-indigo-300 font-sans font-bold text-sm flex items-center gap-1.5">
              <Shield size={14} /> Endpoints disponibles (Header: X-Api-Key: ro_...)
            </div>
            <div># 1. Listar leads paginados (JSON):</div>
            <div className="text-emerald-300">curl -H &quot;X-Api-Key: TU_API_KEY&quot; &quot;{baseUrl}/api/read/leads?limit=100&amp;offset=0&quot;</div>
            <div># 2. Exportar leads a Excel (.xlsx):</div>
            <div className="text-emerald-300">curl -H &quot;X-Api-Key: TU_API_KEY&quot; -o leads.xlsx &quot;{baseUrl}/api/read/leads/exportar?limit=5000&quot;</div>
            <div># 3. Historial de cambios de estado de un lead:</div>
            <div className="text-emerald-300">curl -H &quot;X-Api-Key: TU_API_KEY&quot; &quot;{baseUrl}/api/read/leads/123/historial-estados?solo_estados=true&quot;</div>
            <div># 4. Feed global de cambios de estado entre fechas:</div>
            <div className="text-emerald-300">curl -H &quot;X-Api-Key: TU_API_KEY&quot; &quot;{baseUrl}/api/read/historial-estados?fecha_desde=2026-12-01&quot;</div>
            <div># 5. Catálogos (estados, subestados, fuentes):</div>
            <div className="text-emerald-300">curl -H &quot;X-Api-Key: TU_API_KEY&quot; &quot;{baseUrl}/api/read/catalogos&quot;</div>
          </CardContent>
        </Card>
      )}

      {error && <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">{error}</div>}

      <div className="bg-white dark:bg-[#121a29] rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 dark:bg-slate-900/70 text-xs uppercase text-slate-500 border-b">
            <tr>
              <th className="px-4 py-3">Nombre</th>
              <th className="px-4 py-3">Prefijo Key</th>
              <th className="px-4 py-3">Permisos (Scopes)</th>
              <th className="px-4 py-3">Uso / Límite</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">Cargando llaves...</td></tr>
            ) : keys.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">Aún no hay llaves de solo lectura creadas.</td></tr>
            ) : keys.map(k => (
              <tr key={k.id} className="hover:bg-slate-50/60">
                <td className="px-4 py-3">
                  <div className="font-semibold flex items-center gap-1.5">
                    <KeyRound size={14} className="text-indigo-600" /> {k.nombre}
                  </div>
                  {k.descripcion && <div className="text-xs text-slate-400">{k.descripcion}</div>}
                </td>
                <td className="px-4 py-3 font-mono text-xs">{k.api_key_prefix}••••••••</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    {(k.scopes || []).map(sc => (
                      <span key={sc} className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                        {sc}
                      </span>
                    ))}
                  </div>
                </td>
                <td className="px-4 py-3 text-xs">
                  <div><b>{k.request_count}</b> consultas ({k.rate_limit_per_minute}/min)</div>
                  <div className="text-slate-400">Últ. uso: {k.last_used_at ? k.last_used_at.slice(0, 16).replace('T', ' ') : 'Nunca'}</div>
                </td>
                <td className="px-4 py-3">
                  <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${
                    k.activo && !k.revoked_at
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                      : 'bg-rose-100 text-rose-800 border-rose-200'
                  }`}>
                    {k.activo && !k.revoked_at ? 'Activa' : 'Revocada'}
                  </span>
                </td>
                <td className="px-4 py-3 text-right space-x-1 whitespace-nowrap">
                  <Button size="sm" variant="outline" onClick={() => openLogs(k)} title="Ver logs de uso">
                    <Activity size={13} />
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => handleRegenerate(k)} title="Regenerar secret">
                    <RefreshCw size={13} />
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => handleToggleActive(k)} title={k.activo ? 'Revocar' : 'Reactivar'}>
                    <Power size={13} className={k.activo ? 'text-amber-600' : 'text-emerald-600'} />
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => handleDelete(k)} title="Eliminar">
                    <Trash2 size={13} className="text-rose-600" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Modal Crear Llave */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white dark:bg-[#121a29] rounded-2xl max-w-md w-full p-5 space-y-3 border shadow-xl">
            <h2 className="font-bold text-base border-b pb-2">Crear API Key de Solo Lectura</h2>
            <div>
              <label className="text-xs font-semibold">Nombre / Destino *</label>
              <Input required value={form.nombre} onChange={e => setForm(p => ({ ...p, nombre: e.target.value }))} placeholder="Ej: Power BI Gerencia / Auditoría" className="mt-1 h-9" />
            </div>
            <div>
              <label className="text-xs font-semibold">Descripción</label>
              <Input value={form.descripcion} onChange={e => setForm(p => ({ ...p, descripcion: e.target.value }))} placeholder="Para qué sistema se usará" className="mt-1 h-9" />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold block">Permisos (Solo Lectura)</label>
              {SCOPE_OPTIONS.map(sc => (
                <label key={sc.id} className="flex items-center gap-2 text-xs cursor-pointer">
                  <input type="checkbox" checked={form.scopes.includes(sc.id)} onChange={() => toggleScope(sc.id)} />
                  <span>{sc.label} <code className="text-slate-400">({sc.id})</code></span>
                </label>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-semibold">Límite req/min</label>
                <Input type="number" min={1} max={1000} value={form.rate_limit_per_minute} onChange={e => setForm(p => ({ ...p, rate_limit_per_minute: e.target.value }))} className="mt-1 h-9" />
              </div>
              <div>
                <label className="text-xs font-semibold">IPs permitidas (opcional)</label>
                <Input value={form.ip_whitelist_raw} onChange={e => setForm(p => ({ ...p, ip_whitelist_raw: e.target.value }))} placeholder="1.2.3.4, 5.6.7.8" className="mt-1 h-9" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowModal(false)}>Cancelar</Button>
              <Button type="submit" disabled={form.scopes.length === 0}>Generar API Key</Button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Key Plain (una sola vez) */}
      {secretData?.api_key_plain && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#121a29] rounded-2xl max-w-lg w-full p-5 space-y-3 border shadow-2xl">
            <h2 className="font-bold text-base text-emerald-700">API Key generada: {secretData.nombre}</h2>
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2.5">
              Copia y guarda esta llave ahora. Por seguridad, no volverá a mostrarse en texto plano.
            </p>
            <div className="flex items-center gap-2 bg-slate-100 p-2.5 rounded-lg border font-mono text-xs break-all">
              <span className="flex-1 select-all">{secretData.api_key_plain}</span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  navigator.clipboard?.writeText(secretData.api_key_plain)
                  setCopied(true)
                  setTimeout(() => setCopied(false), 1800)
                }}
              >
                {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
              </Button>
            </div>
            <div className="flex justify-end">
              <Button size="sm" onClick={() => { setSecretData(null); setCopied(false) }}>Entendido</Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Logs */}
      {logsKey && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#121a29] rounded-2xl max-w-2xl w-full max-h-[80vh] overflow-y-auto p-5 space-y-3 border shadow-xl">
            <div className="flex justify-between items-center border-b pb-2">
              <h2 className="font-bold text-sm">Registro de Consultas — {logsKey.nombre}</h2>
              <Button size="sm" variant="ghost" onClick={() => setLogsKey(null)}>Cerrar</Button>
            </div>
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b">
                <tr>
                  <th className="px-3 py-2">Fecha</th>
                  <th className="px-3 py-2">IP</th>
                  <th className="px-3 py-2">Endpoint</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {logs.length === 0 ? (
                  <tr><td colSpan={4} className="px-3 py-6 text-center text-slate-400">Sin consultas registradas.</td></tr>
                ) : logs.map(l => (
                  <tr key={l.id}>
                    <td className="px-3 py-2">{String(l.created_at).slice(0, 19)}</td>
                    <td className="px-3 py-2 font-mono">{l.ip || '—'}</td>
                    <td className="px-3 py-2 font-mono">{l.path}</td>
                    <td className={`px-3 py-2 font-bold ${l.status_code < 400 ? 'text-emerald-600' : 'text-rose-600'}`}>{l.status_code}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
