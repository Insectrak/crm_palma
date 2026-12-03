import { useState, useEffect, useCallback } from 'react'
import { BookOpen, ExternalLink, RefreshCw, MessageSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import useAuthStore from '@/store/authStore'
import api from '@/lib/api'

export default function LibroReclamaciones() {
  const { user } = useAuthStore()
  const isAdmin = user?.role === 'admin'
  const [items, setItems] = useState([])
  const [selected, setSelected] = useState(null)
  const [respText, setRespText] = useState('')
  const [estadoResp, setEstadoResp] = useState('respondido')

  const loadData = useCallback(async () => {
    const res = await api.get('/api/integraciones-erp/libro-reclamaciones')
    setItems(res.data?.items || [])
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  const handleResponder = async (e) => {
    e.preventDefault()
    if (!selected) return
    await api.post(`/api/integraciones-erp/libro-reclamaciones/${selected.id}/responder`, {
      estado: estadoResp,
      respuesta_empresa: respText,
    })
    setSelected(null)
    setRespText('')
    loadData()
  }

  return (
    <div className="p-6 max-w-[1600px] mx-auto space-y-5">
      <div className="bg-white dark:bg-[#121a29] p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="p-2.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-200">
            <BookOpen size={22} />
          </span>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">Libro de Reclamaciones Virtual (INDECOPI)</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Control de reclamos y quejas con plazo máximo legal de 15 días hábiles para atención formal.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/libro-reclamaciones-publico"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
          >
            <ExternalLink size={14} /> Abrir Formulario Público
          </a>
          <Button variant="outline" size="sm" onClick={loadData}><RefreshCw size={14} /></Button>
        </div>
      </div>

      <div className="bg-white dark:bg-[#121a29] rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 dark:bg-slate-900/70 text-xs uppercase text-slate-500 border-b">
            <tr>
              <th className="px-4 py-3">Código</th>
              <th className="px-4 py-3">Tipo</th>
              <th className="px-4 py-3">Consumidor</th>
              <th className="px-4 py-3">Proyecto / Bien</th>
              <th className="px-4 py-3">Detalle</th>
              <th className="px-4 py-3">Vence</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3 text-right">Acción</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {items.length === 0 ? (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">No hay reclamos ni quejas registradas.</td></tr>
            ) : items.map(it => (
              <tr key={it.id} className="hover:bg-slate-50/60">
                <td className="px-4 py-3 font-mono font-bold text-xs">{it.codigo_reclamo}</td>
                <td className="px-4 py-3 uppercase text-xs font-semibold">{it.tipo}</td>
                <td className="px-4 py-3">
                  <div className="font-semibold">{it.consumidor_nombre}</div>
                  <div className="text-xs text-slate-400">{it.consumidor_tipo_doc}: {it.consumidor_num_doc} · {it.consumidor_telefono}</div>
                </td>
                <td className="px-4 py-3 text-xs">{it.sede_proyecto || it.bien_contratado}</td>
                <td className="px-4 py-3 text-xs max-w-xs truncate">{it.detalle_reclamo}</td>
                <td className="px-4 py-3 text-xs">
                  <div>{it.fecha_limite_respuesta}</div>
                  <div className={it.dias_restantes <= 3 ? 'text-rose-600 font-bold' : 'text-slate-400'}>
                    {it.dias_restantes >= 0 ? `${it.dias_restantes} días rest.` : 'VENCIDO'}
                  </div>
                </td>
                <td className="px-4 py-3 text-xs uppercase font-bold">{it.estado}</td>
                <td className="px-4 py-3 text-right">
                  {isAdmin && (
                    <Button size="sm" variant="outline" onClick={() => { setSelected(it); setRespText(it.respuesta_empresa || '') }}>
                      <MessageSquare size={12} className="mr-1" /> Responder
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleResponder} className="bg-white dark:bg-[#121a29] rounded-2xl max-w-lg w-full p-5 space-y-3 border shadow-xl">
            <h2 className="font-bold text-base border-b pb-2">Atender {selected.codigo_reclamo}</h2>
            <div className="text-xs bg-slate-50 p-3 rounded-lg space-y-1">
              <div><b>Reclamo:</b> {selected.detalle_reclamo}</div>
              <div><b>Pedido:</b> {selected.pedido_consumidor}</div>
            </div>
            <select value={estadoResp} onChange={e => setEstadoResp(e.target.value)} className="w-full h-9 text-sm border rounded-md px-2">
              <option value="en_revision">En revisión</option>
              <option value="respondido">Respondido</option>
              <option value="cerrado">Cerrado</option>
            </select>
            <textarea required rows={4} placeholder="Respuesta oficial de Palma del Río..." value={respText} onChange={e => setRespText(e.target.value)} className="w-full text-sm border rounded-md p-2" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setSelected(null)}>Cancelar</Button>
              <Button type="submit">Guardar Respuesta</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
