import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { FolderOpen, Plus, ExternalLink, Download, Copy, Trash2, Monitor, X, Building2, Upload, FileText } from 'lucide-react'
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
  { id: 'speech', label: 'Speech de Ventas' },
  { id: 'otro', label: 'Otros' },
]

export default function RecursosComerciales() {
  const { user } = useAuthStore()
  const canManage = user?.role === 'admin' || hasPermission(user, 'catalogos.fuentes.manage')

  const [items, setItems] = useState([])
  const [catFilter, setCatFilter] = useState('')
  const [proyFilter, setProyFilter] = useState('')
  const [groupByProject, setGroupByProject] = useState(true)
  const [presentationMode, setPresentationMode] = useState(false)
  const [activeSlide, setActiveSlide] = useState(null)
  const [previewBlobUrl, setPreviewBlobUrl] = useState(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [showModal, setShowModal] = useState(false)
  const [saveErr, setSaveErr] = useState('')
  const [copiedId, setCopiedId] = useState(null)
  const [form, setForm] = useState({ titulo: '', categoria: 'brochure', proyecto: '', descripcion: '', url: '', file: null })
  const fileInputRef = useRef(null)

  const loadData = useCallback(async () => {
    const res = await api.get('/api/estrategias-roi/recursos', {
      params: { categoria: catFilter || undefined },
    })
    setItems(res.data?.items || [])
  }, [catFilter])

  useEffect(() => {
    loadData()
  }, [loadData])

  useEffect(() => {
    let revoked = false
    let currentObjUrl = null
    if (!presentationMode || !activeSlide || !activeSlide.tiene_archivo) {
      setPreviewBlobUrl(null)
      return undefined
    }
    setPreviewLoading(true)
    api.get(`/api/estrategias-roi/recursos/${activeSlide.id}/archivo`, { responseType: 'blob' })
      .then((res) => {
        if (revoked) return
        let mime = activeSlide.archivo_mime || res.headers['content-type'] || 'application/pdf'
        if ((!mime || mime === 'application/octet-stream') && (activeSlide.archivo_nombre || '').toLowerCase().endsWith('.pdf')) {
          mime = 'application/pdf'
        }
        currentObjUrl = URL.createObjectURL(new Blob([res.data], { type: mime }))
        setPreviewBlobUrl(currentObjUrl)
      })
      .catch(() => {
        if (!revoked) setPreviewBlobUrl(null)
      })
      .finally(() => {
        if (!revoked) setPreviewLoading(false)
      })
    return () => {
      revoked = true
      if (currentObjUrl) URL.revokeObjectURL(currentObjUrl)
    }
  }, [presentationMode, activeSlide])

  const proyectosList = useMemo(
    () => Array.from(new Set(items.map(i => (i.proyecto || '').trim()).filter(Boolean))).sort(),
    [items],
  )

  const filteredItems = useMemo(() => {
    if (!proyFilter) return items
    if (proyFilter === '__GENERAL__') return items.filter(i => !(i.proyecto || '').trim())
    return items.filter(i => (i.proyecto || '').trim() === proyFilter)
  }, [items, proyFilter])

  const groupedByProject = useMemo(() => {
    const map = new Map()
    for (const r of filteredItems) {
      const key = (r.proyecto || '').trim() || 'Recursos Generales'
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(r)
    }
    return Array.from(map.entries())
  }, [filteredItems])

  const handleSave = async (e) => {
    e.preventDefault()
    setSaveErr('')
    const fd = new FormData()
    fd.append('titulo', form.titulo)
    fd.append('categoria', form.categoria)
    if (form.proyecto) fd.append('proyecto', form.proyecto)
    if (form.descripcion) fd.append('descripcion', form.descripcion)
    if (form.url) fd.append('url', form.url)
    if (form.file) fd.append('file', form.file)
    try {
      await api.post('/api/estrategias-roi/recursos', fd)
      setShowModal(false)
      setForm({ titulo: '', categoria: 'brochure', proyecto: '', descripcion: '', url: '', file: null })
      if (fileInputRef.current) fileInputRef.current.value = ''
      loadData()
    } catch (err) {
      setSaveErr(err?.response?.data?.detail || 'No se pudo guardar el recurso.')
    }
  }

  const handleDelete = async (id) => {
    await api.delete(`/api/estrategias-roi/recursos/${id}`)
    loadData()
  }

  return (
    <div className="p-3 sm:p-6 max-w-[1600px] mx-auto space-y-5">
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

        <div className="flex flex-wrap items-center gap-2">
          <select value={proyFilter} onChange={e => setProyFilter(e.target.value)} className="h-9 text-sm border rounded-md px-3 bg-white dark:bg-slate-900">
            <option value="">Todos los proyectos</option>
            <option value="__GENERAL__">Generales</option>
            {proyectosList.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
          <select value={catFilter} onChange={e => setCatFilter(e.target.value)} className="h-9 text-sm border rounded-md px-3 bg-white dark:bg-slate-900">
            <option value="">Todas las categorías</option>
            {CATS.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <Button variant={groupByProject ? 'secondary' : 'outline'} size="sm" onClick={() => setGroupByProject(v => !v)}>
            <Building2 size={14} className="mr-1" /> {groupByProject ? 'Agrupado por Proyecto' : 'Vista Plana'}
          </Button>
          <Button variant="outline" size="sm" className="border-indigo-300 text-indigo-700" onClick={() => { setActiveSlide(filteredItems[0] || null); setPresentationMode(true) }}>
            <Monitor size={14} className="mr-1" /> Modo Zoom
          </Button>
          {canManage && (
            <Button size="sm" onClick={() => setShowModal(true)}>
              <Plus size={14} className="mr-1" /> Agregar Recurso
            </Button>
          )}
        </div>
      </div>

      {groupByProject ? (
        <div className="space-y-6">
          {groupedByProject.map(([proyName, proyItems]) => (
            <div key={proyName} className="space-y-3">
              <h2 className="text-sm font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300 flex items-center gap-2">
                <Building2 size={15} className="text-indigo-600" /> {proyName} ({proyItems.length})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {proyItems.map(r => (
                  <div key={r.id} className="bg-white dark:bg-[#121a29] p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                          {CATS.find(c => c.id === r.categoria)?.label || r.categoria}
                        </span>
                        {r.proyecto && <span className="text-xs text-slate-500 font-medium">{r.proyecto}</span>}
                      </div>
                      <h3 className="font-bold text-sm mt-2">{r.titulo}</h3>
                      {r.descripcion && <p className="text-xs text-slate-500 mt-1 whitespace-pre-line">{r.descripcion}</p>}
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t text-xs">
                      <div className="flex items-center gap-2 flex-wrap">
                        {r.url && (
                          <>
                            <button
                              type="button"
                              onClick={() => { setActiveSlide(r); setPresentationMode(true) }}
                              className="text-violet-700 font-semibold hover:underline flex items-center gap-1 cursor-pointer"
                            >
                              <Monitor size={12} /> Proyectar
                            </button>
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
                          <>
                            {!r.url && (
                              <button
                                type="button"
                                onClick={() => { setActiveSlide(r); setPresentationMode(true) }}
                                className="text-violet-700 font-semibold hover:underline flex items-center gap-1 cursor-pointer"
                              >
                                <Monitor size={12} /> Proyectar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openAuthenticatedFile(`/api/estrategias-roi/recursos/${r.id}/archivo`, { filename: r.archivo_nombre || 'recurso' })}
                              className="text-emerald-700 font-semibold hover:underline flex items-center gap-1 cursor-pointer"
                            >
                              <Download size={12} /> Archivo
                            </button>
                          </>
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
              </div>
            </div>
          ))}
          {filteredItems.length === 0 && (
            <div className="bg-white dark:bg-[#121a29] p-10 rounded-xl border text-center text-slate-400 text-sm">
              Aún no hay recursos cargados en esta categoría o proyecto. Usa "+ Agregar Recurso" para subir brochures, planos, speechs o videos.
            </div>
          )}
        </div>
      ) : (
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {filteredItems.map(r => (
          <div key={r.id} className="bg-white dark:bg-[#121a29] p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {CATS.find(c => c.id === r.categoria)?.label || r.categoria}
                </span>
                {r.proyecto && <span className="text-xs text-slate-500 font-medium">{r.proyecto}</span>}
              </div>
              <h3 className="font-bold text-sm mt-2">{r.titulo}</h3>
              {r.descripcion && <p className="text-xs text-slate-500 mt-1 whitespace-pre-line">{r.descripcion}</p>}
            </div>

            <div className="flex items-center justify-between pt-2 border-t text-xs">
              <div className="flex items-center gap-2 flex-wrap">
                {r.url && (
                  <>
                    <button
                      type="button"
                      onClick={() => { setActiveSlide(r); setPresentationMode(true) }}
                      className="text-violet-700 font-semibold hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Monitor size={12} /> Proyectar
                    </button>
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
                  <>
                    {!r.url && (
                      <button
                        type="button"
                        onClick={() => { setActiveSlide(r); setPresentationMode(true) }}
                        className="text-violet-700 font-semibold hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <Monitor size={12} /> Proyectar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openAuthenticatedFile(`/api/estrategias-roi/recursos/${r.id}/archivo`, { filename: r.archivo_nombre || 'recurso' })}
                      className="text-emerald-700 font-semibold hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Download size={12} /> Descargar PDF
                    </button>
                  </>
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
        {filteredItems.length === 0 && (
          <div className="col-span-full bg-white dark:bg-[#121a29] p-10 rounded-xl border text-center text-slate-400 text-sm">
            Aún no hay recursos cargados en esta categoría. Usa "+ Agregar Recurso" para subir brochures, planos o videos.
          </div>
        )}
      </div>
      )}

      {/* Modo Presentación limpio para reuniones por Zoom / Meet */}
      {presentationMode && (
        <div className="fixed inset-0 z-[70] bg-slate-950 text-white flex flex-col">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-900">
            <div className="flex items-center gap-3">
              <Monitor size={18} className="text-indigo-400" />
              <div>
                <div className="text-sm font-bold">{activeSlide?.titulo || 'Modo Presentación Comercial'}</div>
                <div className="text-[11px] text-slate-400">{activeSlide?.proyecto || 'Palma del Río Inmobiliaria'} · Sin menú interno para compartir pantalla</div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={activeSlide?.id || ''}
                onChange={e => setActiveSlide(filteredItems.find(x => String(x.id) === e.target.value) || null)}
                className="h-8 text-xs rounded bg-slate-800 border border-slate-700 px-2 text-white max-w-[240px]"
              >
                {filteredItems.map(r => (
                  <option key={r.id} value={r.id}>{r.proyecto ? `[${r.proyecto}] ` : ''}{r.titulo}</option>
                ))}
              </select>
              <Button size="sm" variant="ghost" className="text-white hover:bg-slate-800" onClick={() => setPresentationMode(false)}>
                <X size={16} className="mr-1" /> Salir
              </Button>
            </div>
          </div>
          <div className="flex-1 overflow-auto p-4 flex items-center justify-center">
            {!activeSlide ? (
              <p className="text-slate-400 text-sm">Selecciona un recurso del listado superior para proyectarlo.</p>
            ) : activeSlide.url ? (
              <div className="w-full h-full flex flex-col gap-3">
                <iframe
                  title={activeSlide.titulo}
                  src={activeSlide.url}
                  className="w-full flex-1 rounded-xl border border-slate-800 bg-white min-h-[75vh]"
                />
                <div className="text-xs text-slate-400 flex items-center justify-between">
                  <span>{activeSlide.descripcion || ''}</span>
                  <a href={activeSlide.url} target="_blank" rel="noreferrer" className="text-indigo-400 underline">Abrir enlace directo en nueva pestaña</a>
                </div>
              </div>
            ) : activeSlide.tiene_archivo ? (
              <div className="w-full h-full flex flex-col gap-3">
                {previewLoading ? (
                  <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">Cargando vista previa...</div>
                ) : previewBlobUrl && (activeSlide.archivo_mime || '').startsWith('image/') ? (
                  <div className="flex-1 flex items-center justify-center overflow-auto bg-slate-900 rounded-xl border border-slate-800 p-3">
                    <img src={previewBlobUrl} alt={activeSlide.titulo} className="max-h-[78vh] max-w-full object-contain rounded" />
                  </div>
                ) : previewBlobUrl && ((activeSlide.archivo_mime || '').includes('pdf') || (activeSlide.archivo_nombre || '').toLowerCase().endsWith('.pdf')) ? (
                  <iframe
                    title={activeSlide.titulo}
                    src={previewBlobUrl}
                    className="w-full flex-1 rounded-xl border border-slate-800 bg-white min-h-[75vh]"
                  />
                ) : previewBlobUrl ? (
                  <div className="flex-1 flex flex-col items-center justify-center bg-slate-900 rounded-xl border border-slate-800 p-6 text-center gap-3 min-h-[50vh]">
                    <FileText size={40} className="text-slate-400" />
                    <p className="text-sm font-medium text-slate-200">{activeSlide.archivo_nombre}</p>
                    <p className="text-xs text-slate-400">Vista previa directa no disponible para este formato. Descárgalo para abrirlo.</p>
                  </div>
                ) : (
                  <div className="max-w-2xl mx-auto w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
                    <h2 className="text-xl font-bold">{activeSlide.titulo}</h2>
                    {activeSlide.descripcion && <p className="text-sm text-slate-200 whitespace-pre-line">{activeSlide.descripcion}</p>}
                  </div>
                )}
                <div className="text-xs text-slate-400 flex items-center justify-between">
                  <span>{activeSlide.descripcion || activeSlide.archivo_nombre || ''}</span>
                  <Button
                    size="sm"
                    onClick={() => openAuthenticatedFile(`/api/estrategias-roi/recursos/${activeSlide.id}/archivo`, { filename: activeSlide.archivo_nombre || 'recurso' })}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    <Download size={14} className="mr-1.5" /> Descargar ({activeSlide.archivo_nombre})
                  </Button>
                </div>
              </div>
            ) : (
              <div className="max-w-2xl w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
                <h2 className="text-xl font-bold">{activeSlide.titulo}</h2>
                {activeSlide.descripcion && (
                  <p className="text-sm text-slate-200 whitespace-pre-line leading-relaxed">{activeSlide.descripcion}</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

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
              <label className="text-xs font-semibold block mb-1.5 text-slate-700 dark:text-slate-200">
                O adjuntar archivo hasta 100 MB (Brochure PDF, Plano, Imagen, Lista)
              </label>
              <input
                ref={fileInputRef}
                type="file"
                onChange={e => setForm(p => ({ ...p, file: e.target.files?.[0] || null }))}
                className="hidden"
              />
              {!form.file ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border-2 border-dashed border-violet-300 dark:border-violet-700 bg-violet-50/70 dark:bg-violet-950/30 hover:bg-violet-100/80 dark:hover:bg-violet-900/40 hover:border-violet-500 transition-colors text-left cursor-pointer group"
                >
                  <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-violet-600 group-hover:bg-violet-700 text-white text-xs font-semibold shadow-sm shrink-0 transition-colors">
                    <Upload size={14} /> Seleccionar archivo
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    Haz clic aquí para adjuntar PDF, imagen, plano o Excel
                  </span>
                </button>
              ) : (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/30">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="p-1.5 rounded-lg bg-emerald-600 text-white shrink-0">
                      <FileText size={14} />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-emerald-900 dark:text-emerald-200 truncate">
                        {form.file.name}
                      </div>
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                        {(form.file.size / (1024 * 1024)).toFixed(2)} MB
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-7 px-2 text-xs"
                    >
                      Cambiar
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setForm(p => ({ ...p, file: null }))
                        if (fileInputRef.current) fileInputRef.current.value = ''
                      }}
                      className="h-7 w-7 p-0 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                      title="Quitar archivo"
                    >
                      <X size={14} />
                    </Button>
                  </div>
                </div>
              )}
            </div>
            <textarea
              placeholder={form.categoria === 'speech' ? 'Texto del Speech de Ventas (guion para leer o proyectar)...' : 'Descripción corta'}
              value={form.descripcion}
              onChange={e => setForm(p => ({ ...p, descripcion: e.target.value }))}
              rows={form.categoria === 'speech' ? 4 : 2}
              className="w-full text-sm border rounded-md p-2"
            />
            {saveErr && <div className="p-2 rounded bg-rose-50 border border-rose-200 text-rose-700 text-xs">{saveErr}</div>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => { setShowModal(false); setSaveErr('') }}>Cancelar</Button>
              <Button type="submit">Guardar Recurso</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
