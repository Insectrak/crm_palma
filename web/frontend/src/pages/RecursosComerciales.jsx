import { useState, useEffect, useCallback } from 'react'
import { FolderOpen, Plus, ExternalLink, Download, Copy, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import useAuthStore from '@/store/authStore'
import { hasPermission } from '@/lib/permissions'
import api from '@/lib/api'
import { openAuthenticatedFile } from '@/lib/authFileViewer'

const CATS = [
  { id: 'brochure', label: 'Brochures' },
  { id: 'plano', label: 'Planos' },
  { id: 'landing', label: 'Landing Pages' },
  { id: 'video', label: 'Videos / Tours' },
  { id: 'tarifario', label: 'Lista de Precios' },
  { id: 'otro', label: 'Otros' },
]

export default function RecursosComerciales() {
  const { user } = useAuthStore()
  const canManage = user?.role === 'admin' || hasPermission(user, 'catalogos.fuentes.manage')

  const [items, setItems] = useState([])
  const [catFilter, setCatFilter] = useState('')
  const [showModal, setShowModal] = useState(false)
  const [copiedId, setCopiedId] = useState(null)
  const [form, setForm] = useState({ titulo: '', categoria: 'brochure', proyecto: '', descripcion: '', url: '', file: null })

  const loadData = useCallback(async () => {
    const res = await api.get('/api/estrategias-roi/recursos', {
      params: { categoria: catFilter || undefined },
    })
    setItems(res.data?.items || [])
  }, [catFilter])

  useEffect(() => {
    loadData()
  }, [loadData])

  const handleSave = async (e) => {
    e.preventDefault()
    const fd = new FormData()
    fd.append('titulo', form.titulo)
    fd.append('categoria', form.categoria)
    if (form.proyecto) fd.append('proyecto', form.proyecto)
    if (form.descripcion) fd.append('descripcion', form.descripcion)
    if (form.url) fd.append('url', form.url)
    if (form.file) fd.append('file', form.file)
    await api.post('/api/estrategias-roi/recursos', fd)
    setShowModal(false)
    setForm({ titulo: '', categoria: 'brochure', proyecto: '', descripcion: '', url: '', file: null })
    loadData()
  }

  const handleDelete = async (id) => {
    await api.delete(`/api/estrategias-roi/recursos/${id}`)
    loadData()
  }

  return (
    <div className="p-6 max-w-[1600px] mx-auto space-y-5">
      <div className="bg-white dark:bg-[#121a29] p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="p-2.5 rounded-xl bg-violet-50 text-violet-700 border border-violet-200">
            <FolderOpen size={22} />
          </span>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">Recursos Comerciales</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Brochures, planos de lotización, landings, videos y listas de precios disponibles para envío inmediato al cliente.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select value={catFilter} onChange={e => setCatFilter(e.target.value)} className="h-9 text-sm border rounded-md px-3 bg-white dark:bg-slate-900">
            <option value="">Todas las categorías</option>
            {CATS.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          {canManage && (
            <Button size="sm" onClick={() => setShowModal(true)}>
              <Plus size={14} className="mr-1" /> Agregar Recurso
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {items.map(r => (
          <div key={r.id} className="bg-white dark:bg-[#121a29] p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {r.categoria}
                </span>
                {r.proyecto && <span className="text-xs text-slate-500 font-medium">{r.proyecto}</span>}
              </div>
              <h3 className="font-bold text-sm mt-2">{r.titulo}</h3>
              {r.descripcion && <p className="text-xs text-slate-500 mt-1">{r.descripcion}</p>}
            </div>

            <div className="flex items-center justify-between pt-2 border-t text-xs">
              <div className="flex items-center gap-2">
                {r.url && (
                  <>
                    <a href={r.url} target="_blank" rel="noreferrer" className="text-indigo-700 font-semibold hover:underline flex items-center gap-1">
                      <ExternalLink size={12} /> Abrir
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(r.url)
                        setCopiedId(r.id)
                        setTimeout(() => setCopiedId(null), 1500)
                      }}
                      className="text-slate-600 hover:text-slate-900 flex items-center gap-1"
                    >
                      <Copy size={12} /> {copiedId === r.id ? 'Copiado' : 'Copiar link'}
                    </button>
                  </>
                )}
                {r.tiene_archivo && (
                  <button
                    type="button"
                    onClick={() => openAuthenticatedFile(`/api/estrategias-roi/recursos/${r.id}/archivo`, { filename: r.archivo_nombre || 'recurso' })}
                    className="text-emerald-700 font-semibold hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Download size={12} /> Descargar PDF
                  </button>
                )}
              </div>
              {canManage && (
                <button type="button" onClick={() => handleDelete(r.id)} className="text-rose-500 hover:text-rose-700">
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          </div>
        ))}
        {items.length === 0 && (
          <div className="col-span-full bg-white dark:bg-[#121a29] p-10 rounded-xl border text-center text-slate-400 text-sm">
            Aún no hay recursos cargados en esta categoría. Usa "+ Agregar Recurso" para subir brochures, planos o videos.
          </div>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-white dark:bg-[#121a29] rounded-2xl max-w-md w-full p-5 space-y-3 border shadow-xl">
            <h2 className="font-bold text-base border-b pb-2">Subir Recurso Comercial</h2>
            <Input required placeholder="Título del recurso *" value={form.titulo} onChange={e => setForm(p => ({ ...p, titulo: e.target.value }))} />
            <div className="grid grid-cols-2 gap-2">
              <select value={form.categoria} onChange={e => setForm(p => ({ ...p, categoria: e.target.value }))} className="border rounded-md px-2 py-2 text-sm">
                {CATS.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
              <Input placeholder="Proyecto (opcional)" value={form.proyecto} onChange={e => setForm(p => ({ ...p, proyecto: e.target.value }))} />
            </div>
            <Input type="url" placeholder="URL externa / video / tour (opcional)" value={form.url} onChange={e => setForm(p => ({ ...p, url: e.target.value }))} />
            <div>
              <label className="text-xs font-semibold block mb-1">O adjuntar archivo (Brochure PDF, Plano, Lista)</label>
              <input type="file" onChange={e => setForm(p => ({ ...p, file: e.target.files?.[0] || null }))} className="text-xs w-full" />
            </div>
            <textarea placeholder="Descripción corta" value={form.descripcion} onChange={e => setForm(p => ({ ...p, descripcion: e.target.value }))} rows={2} className="w-full text-sm border rounded-md p-2" />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowModal(false)}>Cancelar</Button>
              <Button type="submit">Guardar Recurso</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
