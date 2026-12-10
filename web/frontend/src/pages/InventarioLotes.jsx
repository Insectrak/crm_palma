import { Building2 } from 'lucide-react'
import InventarioCotizadorTab from '@/components/gestion-lotes/InventarioCotizadorTab'
import useAuthStore from '@/store/authStore'
import useCopyProtection from '@/hooks/useCopyProtection'

export default function InventarioLotes() {
  const { user } = useAuthStore()
  useCopyProtection(user?.role === 'asesor', 'inventario_lotes')

  return (
    <div className="p-3 sm:p-6 max-w-[1600px] mx-auto space-y-5">
      <div className="bg-white dark:bg-[#121a29] p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-3">
        <span className="p-2.5 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200">
          <Building2 size={22} />
        </span>
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Inventario Total de Lotes y Cotizador
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Consulta disponibilidad de lotes por proyecto y genera proformas comerciales imprimibles en PDF.
          </p>
        </div>
      </div>

      <InventarioCotizadorTab />
    </div>
  )
}
