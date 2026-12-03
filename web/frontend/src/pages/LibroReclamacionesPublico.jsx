import { useState } from 'react'
import { BookOpen, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import api from '@/lib/api'

export default function LibroReclamacionesPublico() {
  const [form, setForm] = useState({
    tipo: 'reclamo',
    sede_proyecto: '',
    consumidor_nombre: '',
    consumidor_tipo_doc: 'DNI',
    consumidor_num_doc: '',
    consumidor_domicilio: '',
    consumidor_telefono: '',
    consumidor_email: '',
    bien_contratado: 'inmueble',
    monto_reclamado: '',
    descripcion_bien: '',
    detalle_reclamo: '',
    pedido_consumidor: '',
  })
  const [constancia, setConstancia] = useState(null)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setSending(true)
    try {
      const res = await api.post('/api/integraciones-erp/libro-reclamaciones/publico', {
        ...form,
        monto_reclamado: form.monto_reclamado ? parseFloat(form.monto_reclamado) : null,
      })
      setConstancia(res.data)
    } catch (err) {
      setError(err?.response?.data?.detail || 'Verifica los campos ingresados')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 py-10 px-4">
      <div className="max-w-2xl mx-auto bg-white rounded-2xl shadow-sm border p-6 space-y-5">
        <div className="flex items-center gap-3 border-b pb-4">
          <span className="p-2.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-200"><BookOpen size={24} /></span>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Libro de Reclamaciones Virtual</h1>
            <p className="text-xs text-slate-500">Conforme al Código de Protección y Defensa del Consumidor — Ley N° 29571 (INDECOPI)</p>
          </div>
        </div>

        {constancia ? (
          <div className="p-6 bg-emerald-50 border border-emerald-200 rounded-xl text-center space-y-2">
            <CheckCircle2 size={36} className="text-emerald-600 mx-auto" />
            <h2 className="font-bold text-lg text-emerald-900">Hoja de Reclamación Registrada</h2>
            <p className="text-sm text-emerald-800">Código: <b className="font-mono text-base">{constancia.codigo_reclamo}</b></p>
            <p className="text-xs text-emerald-700">Fecha máxima de respuesta legal (15 días hábiles): <b>{constancia.fecha_limite_respuesta}</b></p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded text-sm">{error}</div>}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold">Tipo *</label>
                <select value={form.tipo} onChange={e => setForm(p => ({ ...p, tipo: e.target.value }))} className="w-full mt-1 h-9 text-sm border rounded px-2">
                  <option value="reclamo">Reclamo (disconformidad con el inmueble/servicio)</option>
                  <option value="queja">Queja (malestar por atención al cliente)</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold">Proyecto / Sede</label>
                <Input value={form.sede_proyecto} onChange={e => setForm(p => ({ ...p, sede_proyecto: e.target.value }))} placeholder="Ej: Puerto Palmeras" className="mt-1 h-9" />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="text-xs font-semibold">Nombres y Apellidos *</label>
                <Input required value={form.consumidor_nombre} onChange={e => setForm(p => ({ ...p, consumidor_nombre: e.target.value }))} className="mt-1 h-9" />
              </div>
              <div>
                <label className="text-xs font-semibold">DNI / CE *</label>
                <Input required value={form.consumidor_num_doc} onChange={e => setForm(p => ({ ...p, consumidor_num_doc: e.target.value }))} className="mt-1 h-9" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold">Teléfono *</label>
                <Input required value={form.consumidor_telefono} onChange={e => setForm(p => ({ ...p, consumidor_telefono: e.target.value }))} className="mt-1 h-9" />
              </div>
              <div>
                <label className="text-xs font-semibold">Correo Electrónico</label>
                <Input type="email" value={form.consumidor_email} onChange={e => setForm(p => ({ ...p, consumidor_email: e.target.value }))} className="mt-1 h-9" />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold">Detalle del Reclamo o Queja *</label>
              <textarea required rows={3} minLength={10} value={form.detalle_reclamo} onChange={e => setForm(p => ({ ...p, detalle_reclamo: e.target.value }))} className="w-full mt-1 text-sm border rounded p-2" />
            </div>
            <div>
              <label className="text-xs font-semibold">Pedido del Consumidor *</label>
              <textarea required rows={2} minLength={5} value={form.pedido_consumidor} onChange={e => setForm(p => ({ ...p, pedido_consumidor: e.target.value }))} className="w-full mt-1 text-sm border rounded p-2" />
            </div>
            <Button type="submit" disabled={sending} className="w-full">
              {sending ? 'Registrando...' : 'Enviar Hoja de Reclamación'}
            </Button>
          </form>
        )}
      </div>
    </div>
  )
}
