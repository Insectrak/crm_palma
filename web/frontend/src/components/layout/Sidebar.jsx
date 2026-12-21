import { memo, useState, useEffect, useRef, useMemo } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import {
  Home, Users2, UserPlus, Upload,
  BarChart2, Phone, CalendarDays, Building2,
  PanelLeftClose, PanelLeftOpen,
  Shuffle, FileText, FileSpreadsheet, MessageCircle, Archive, Plug, Target, LayoutGrid, Activity,
  RotateCcw, LayoutDashboard, Megaphone, Trash2, Sparkles, ShieldCheck, Compass,
  Car, Scale, Calculator, DollarSign, Award, FolderOpen, BookOpen, Map,
  ChevronDown, Briefcase,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import useAuthStore from '@/store/authStore'
import useBrandStore from '@/store/brandStore'
import api from '@/lib/api'
import { safeLocal } from '@/lib/safeStorage'
import { SIDEBAR_MENU_ITEMS, isMenuItemVisible, groupMenuItemsByCategory } from '@/lib/menuCatalog'

const MENU_ICONS = {
  inicio: Home,
  leads: Users2,
  leads_recuperados: RotateCcw,
  agenda: CalendarDays,
  movilidad: Car,
  inventario_lotes: Calculator,
  recursos: FolderOpen,
  chat: MessageCircle,
  llamadas: Phone,
  carga_masiva: Upload,
  supervision_control: ShieldCheck,
  gestion_lotes: FileSpreadsheet,
  bandeja_legal: Scale,
  estrategias_roi: DollarSign,
  evaluacion_crm: Award,
  comisiones: DollarSign,
  libro_reclamaciones: BookOpen,
  dashboard_jefatura: LayoutDashboard,
  bolsa_tmk: RotateCcw,
  historicos: Archive,
  papelera_leads: Trash2,
  asignacion: UserPlus,
  formularios: FileText,
  reportes: BarChart2,
  reportes_especiales: Sparkles,
  dashboards: LayoutGrid,
  metas: Target,
  leads_campanas: Megaphone,
  estrategias_externas: Compass,
  rotacion: Shuffle,
  rendimiento_ads: Activity,
  integraciones: Plug,
}

const CATEGORY_ICONS = {
  comercial: Briefcase,
  finanzas_legal: Scale,
  equipo: ShieldCheck,
  cartera: Shuffle,
  marketing_sistema: BarChart2,
}

const ALL_MENU_ITEMS = SIDEBAR_MENU_ITEMS.map((item) => ({
  ...item,
  icon: MENU_ICONS[item.key],
}))

// V070.55 — Tooltip rediseñado al patrón estándar:
//   - Fondo blanco con borde sutil + sombra profunda (en lugar de negro
//     instantáneo).
//   - Delay de 250ms en el hover para no aparecer en cada movimiento de
//     mouse al recorrer el menú (estándar patrón estándar).
//   - Flecha apuntando al icono.
function SideTooltip({ text, children }) {
  return (
    <div className="relative group/tip w-full">
      {children}
      <div className="fixed left-16 ml-3 px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 text-xs font-medium rounded-lg
                      whitespace-nowrap opacity-0 pointer-events-none group-hover/tip:opacity-100
                      transition-opacity duration-200 delay-200 z-[9999]
                      shadow-[0_4px_16px_rgba(0,0,0,0.12)] border border-gray-200 dark:border-slate-700
                      -translate-y-1/2">
        {text}
        <div className="absolute right-full top-1/2 -translate-y-1/2 border-[6px] border-transparent border-r-white dark:border-r-slate-800" />
        <div className="absolute right-full top-1/2 -translate-y-1/2 -mr-[1px] border-[6px] border-transparent border-r-gray-200 dark:border-r-slate-700 -z-10" />
      </div>
    </div>
  )
}

function MenuItem({ icon: Icon, label, path, badge, collapsed, compact = false, onNavigate }) {
  const link = (
    <NavLink
      to={path}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'relative flex items-center rounded-lg font-medium transition-all duration-150 w-full',
          compact ? 'text-[13px]' : 'text-sm',
          'outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-white/30 focus-visible:ring-offset-0',
          collapsed ? 'justify-center p-2.5' : compact ? 'gap-2.5 px-2.5 py-1.5' : 'gap-3 px-3 py-2',
          isActive
            ? 'bg-[var(--brand-primary)] text-white shadow-[0_2px_8px_rgba(var(--brand-primary-rgb),0.35)] before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-r-full before:bg-white/90'
            : 'text-slate-400 hover:bg-white/7 hover:text-slate-100'
        )
      }
    >
      {Icon && <Icon size={17} className="shrink-0" />}
      {!collapsed && <span className="flex-1 truncate">{label}</span>}
      {!collapsed && badge > 0 && (
        <span className="bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center leading-tight">
          {badge > 99 ? '99+' : badge}
        </span>
      )}
      {collapsed && badge > 0 && (
        <span className="absolute top-0.5 right-0.5 w-2 h-2 bg-red-500 rounded-full ring-2 ring-[var(--brand-sidebar-bg,#0f172a)]" />
      )}
    </NavLink>
  )

  if (collapsed) {
    return (
      <div className="relative">
        <SideTooltip text={badge > 0 ? `${label} (${badge > 99 ? '99+' : badge})` : label}>
          {link}
        </SideTooltip>
      </div>
    )
  }

  return link
}

// V067.1 — memo: el Sidebar no recibe props, asi que con React.memo y
// comparador default se monta UNA sola vez por sesion y solo se re-renderiza
// cuando cambian sus subscripciones internas (auth store, brand store,
// chatBadge, sinAsignar, collapsed). Antes, cualquier URL change del Router
// hacia que <Layout> re-renderizara, lo que provocaba el "parpadeo" visual
// percibido al crear/eliminar vistas o filtros que tocan el ?view= param.
function Sidebar() {
  const { user } = useAuthStore()
  const brand = useBrandStore((s) => s.brand)
  const { pathname } = useLocation()
  const [sinAsignar, setSinAsignar] = useState(0)
  const [chatBadge, setChatBadge] = useState(0)

  // V070.55 — Auto-collapse responsive:
  //   - Si el user ya tiene una preferencia guardada (toggled manualmente),
  //     respetarla siempre.
  //   - Si no tiene preferencia (primer mount), default = colapsado en
  //     viewports <1024px (tablets y laptops chicas). Asi entra mas
  //     contenido sin sacrificar la barra lateral.
  //   - Esto matchea el patron patrón premium/patrón estándar/patrón estándar en
  //     responsive breakpoints.
  const [collapsed, setCollapsed] = useState(() => {
    const saved = safeLocal.getItem('sidebar_collapsed')
    if (saved !== null) return saved === 'true'
    return typeof window !== 'undefined' && window.innerWidth < 1024
  })

  // Marca "user-touched" para no override la preferencia explicita del user
  // si después cambia el tamaño del viewport.
  const toggleCollapsed = () => {
    const next = !collapsed
    setCollapsed(next)
    safeLocal.setItem('sidebar_collapsed', String(next))
  }

  // Solo aplica auto-collapse si el user NO ha tocado el toggle manualmente.
  useEffect(() => {
    if (safeLocal.getItem('sidebar_collapsed') !== null) return // user touched
    const handleResize = () => {
      const shouldCollapse = window.innerWidth < 1024
      setCollapsed(shouldCollapse)
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  const role = user?.role || 'asesor'
  const [jefaturaAcceso, setJefaturaAcceso] = useState(false)

  useEffect(() => {
    if (role === 'supervisor') {
      api.get('/api/dashboard/jefatura/mi-acceso')
        .then(res => setJefaturaAcceso(res.data?.acceso === true))
        .catch(() => setJefaturaAcceso(false))
    }
  }, [role])

  const visibleItems = useMemo(
    () => ALL_MENU_ITEMS.filter((item) => isMenuItemVisible(item, user, { jefaturaAcceso })),
    [user, jefaturaAcceso]
  )

  const groupedCategories = useMemo(
    () => groupMenuItemsByCategory(visibleItems),
    [visibleItems]
  )

  const isRouteActive = (path) => pathname === path || pathname.startsWith(`${path}/`)

  // Categorías abiertas en modo expandido (persistidas + auto-apertura de la categoría activa)
  const [openCategories, setOpenCategories] = useState(() => {
    try {
      const saved = safeLocal.getItem('sidebar_open_categories')
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed)) return parsed
      }
    } catch { /* ignore */ }
    return ['comercial']
  })

  useEffect(() => {
    const activeCat = groupedCategories.find(
      (cat) => cat.collapsible && cat.items.some((it) => isRouteActive(it.path))
    )
    if (!activeCat) return
    setOpenCategories((prev) => {
      if (prev.includes(activeCat.id)) return prev
      const next = [...prev, activeCat.id]
      safeLocal.setItem('sidebar_open_categories', JSON.stringify(next))
      return next
    })
  }, [pathname, groupedCategories])

  const toggleCategory = (catId) => {
    setOpenCategories((prev) => {
      const next = prev.includes(catId)
        ? prev.filter((id) => id !== catId)
        : [...prev, catId]
      safeLocal.setItem('sidebar_open_categories', JSON.stringify(next))
      return next
    })
  }

  // Popover flotante para categorías cuando el sidebar está colapsado
  const [popoverCat, setPopoverCat] = useState(null) // { id, top }
  const closePopoverTimer = useRef(null)

  const cancelClosePopover = () => {
    if (closePopoverTimer.current) {
      clearTimeout(closePopoverTimer.current)
      closePopoverTimer.current = null
    }
  }

  const scheduleClosePopover = () => {
    cancelClosePopover()
    closePopoverTimer.current = setTimeout(() => {
      setPopoverCat(null)
    }, 160)
  }

  const openCatPopover = (catId, el) => {
    cancelClosePopover()
    if (!el) return
    const rect = el.getBoundingClientRect()
    const maxTop = typeof window !== 'undefined' ? Math.max(8, window.innerHeight - 320) : rect.top
    setPopoverCat({ id: catId, top: Math.min(rect.top, maxTop) })
  }

  const toggleCatPopover = (catId, el) => {
    cancelClosePopover()
    setPopoverCat((prev) => {
      if (prev?.id === catId) return null
      if (!el) return null
      const rect = el.getBoundingClientRect()
      const maxTop = typeof window !== 'undefined' ? Math.max(8, window.innerHeight - 320) : rect.top
      return { id: catId, top: Math.min(rect.top, maxTop) }
    })
  }

  useEffect(() => {
    setPopoverCat(null)
  }, [pathname, collapsed])

  useEffect(() => () => cancelClosePopover(), [])

  const getItemBadge = (item) => (
    item.path === '/asignacion' ? sinAsignar
      : item.path === '/chat' ? chatBadge
        : 0
  )

  // V070.79 — UX fix: badge de "sin asignar" responsive (solo para admin).
  useEffect(() => {
    if (role !== 'admin') return
    const fetchSinAsignar = () => {
      api.get('/api/leads?sin_asesor=true&limit=1')
        .then(res => setSinAsignar(res.data?.total || 0))
        .catch(() => { })
    }
    fetchSinAsignar()
    const interval = setInterval(fetchSinAsignar, 15_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchSinAsignar()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('leads:assignment-changed', fetchSinAsignar)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('leads:assignment-changed', fetchSinAsignar)
    }
  }, [role])

  // Chat: badge de chats no leidos (todos los roles). 10s + refresh al
  // volver a la pestaña + refresh inmediato cuando Chat.jsx dispara el
  // evento 'chat:unread-changed' al abrir una conversacion (evita el lag
  // de hasta 15s en que el badge rojo seguia apareciendo aunque el usuario
  // ya habia entrado al chat).
  useEffect(() => {
    const fetchUnread = () => {
      api.get('/api/whatsapp/unread_summary')
        .then(res => setChatBadge(res.data?.badge_total || 0))
        .catch(() => { })
    }
    fetchUnread()
    const interval = setInterval(fetchUnread, 10000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchUnread()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('chat:unread-changed', fetchUnread)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('chat:unread-changed', fetchUnread)
    }
  }, [])

  return (
    <aside
      // V067.6 — REVERT parcial de V067.5: `isolation: isolate` + `contain:
      // layout paint` cortaban la cascada de repaints pero rompieron el
      // posicionamiento de los popups que se montan via createPortal a
      // document.body (FilterBuilder, PortalSelect, etc): el popup se
      // renderizaba en coordenadas erroneas, encimando el sidebar.
      // Aceptamos un parpadeo minimo a cambio de tener todos los dropdowns
      // funcionando. La memo(Sidebar) sigue activa y absorbe los re-renders
      // de React; el residual visual es solo paint del browser y es leve.
      style={{ backgroundColor: brand.sidebar_bg }}
      className={cn(
        'h-screen flex flex-col shrink-0 shadow-[4px_0_24px_rgba(0,0,0,0.25)] transition-[width] duration-300 ease-in-out overflow-hidden',
        collapsed ? 'w-16' : 'w-64'
      )}
    >
      {/* Logo + toggle */}
      <div className={cn(
        'border-b border-white/8 flex items-center',
        collapsed ? 'p-3 justify-center flex-col gap-2' : 'px-4 py-3 justify-between'
      )}>
        {!collapsed && (
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shadow-[0_2px_8px_rgba(0,0,0,0.4)] shrink-0 overflow-hidden"
              style={{ backgroundColor: brand.logo_data_url ? 'transparent' : brand.primary_color }}
            >
              {brand.logo_data_url
                ? <img src={brand.logo_data_url} alt="logo" className="w-full h-full object-contain" />
                : <Building2 size={20} className="text-white" />}
            </div>
            <div className="min-w-0">
              <p className="text-white font-bold text-sm leading-tight truncate">{brand.company_name}</p>
              <p className="text-white/60 text-xs truncate">{brand.company_subtitle}</p>
            </div>
          </div>
        )}

        {collapsed && (
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shadow-[0_2px_8px_rgba(0,0,0,0.4)] overflow-hidden"
            style={{ backgroundColor: brand.logo_data_url ? 'transparent' : brand.primary_color }}
          >
            {brand.logo_data_url
              ? <img src={brand.logo_data_url} alt="logo" className="w-full h-full object-contain" />
              : <Building2 size={20} className="text-white" />}
          </div>
        )}

        {/* V070.55 — Toggle con icono dinámico (patrón estándar Lightning):
              - PanelLeftClose cuando expandido → indica "lo voy a cerrar"
              - PanelLeftOpen cuando colapsado → indica "lo voy a abrir"
            Feedback visual claro de qué pasará al hacer click. */}
        <button
          onClick={toggleCollapsed}
          className={cn(
            'text-slate-400 hover:text-white hover:bg-white/10 rounded-lg transition-all p-1.5',
            collapsed && 'mt-1'
          )}
          title={collapsed ? 'Expandir menú lateral' : 'Colapsar menú lateral'}
          aria-label={collapsed ? 'Expandir menú lateral' : 'Colapsar menú lateral'}
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>

      {/* Navegación híbrida: accesos directos arriba + categorías colapsables */}
      <nav
        className={cn(
          'flex-1 overflow-y-auto overflow-x-hidden [&::-webkit-scrollbar]:hidden',
          collapsed ? 'p-2 space-y-1' : 'p-3 space-y-1'
        )}
        style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
      >
        {groupedCategories.map((cat, catIdx) => {
          const isCollapsible = cat.collapsible
          const hasPrev = catIdx > 0

          if (!isCollapsible) {
            return (
              <div key={cat.id} className="space-y-0.5">
                {cat.items.map((item) => (
                  <MenuItem
                    key={item.path}
                    {...item}
                    badge={getItemBadge(item)}
                    collapsed={collapsed}
                  />
                ))}
              </div>
            )
          }

          const CatIcon = CATEGORY_ICONS[cat.id] || FolderOpen
          const catBadge = cat.items.reduce((acc, it) => acc + getItemBadge(it), 0)
          const hasActiveChild = cat.items.some((it) => isRouteActive(it.path))
          const isOpen = openCategories.includes(cat.id)
          const showTopDivider = hasPrev && groupedCategories[catIdx - 1]?.collapsible === false

          if (collapsed) {
            const isPopoverOpen = popoverCat?.id === cat.id
            return (
              <div
                key={cat.id}
                onMouseEnter={(e) => openCatPopover(cat.id, e.currentTarget)}
                onMouseLeave={scheduleClosePopover}
              >
                {showTopDivider && <div className="my-2 mx-auto h-px w-6 bg-white/10" />}
                <button
                  type="button"
                  onClick={(e) => toggleCatPopover(cat.id, e.currentTarget)}
                  aria-label={cat.label}
                  aria-expanded={isPopoverOpen}
                  className={cn(
                    'relative flex items-center justify-center p-2.5 rounded-lg transition-all duration-150 w-full cursor-pointer',
                    'outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-white/30',
                    hasActiveChild
                      ? 'bg-[var(--brand-primary)]/20 text-white before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-r-full before:bg-[var(--brand-primary)]'
                      : isPopoverOpen
                        ? 'bg-white/10 text-white'
                        : 'text-slate-400 hover:bg-white/7 hover:text-slate-100'
                  )}
                >
                  <CatIcon size={17} className="shrink-0" />
                  {catBadge > 0 && (
                    <span className="absolute top-0.5 right-0.5 w-2 h-2 bg-red-500 rounded-full ring-2 ring-[var(--brand-sidebar-bg,#0f172a)]" />
                  )}
                </button>
              </div>
            )
          }

          return (
            <div key={cat.id}>
              {showTopDivider && <div className="my-2 mx-1 h-px bg-white/10" />}
              <button
                type="button"
                onClick={() => toggleCategory(cat.id)}
                aria-expanded={isOpen}
                className={cn(
                  'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold transition-all duration-150 cursor-pointer',
                  'outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-white/30',
                  hasActiveChild && !isOpen
                    ? 'bg-[var(--brand-primary)]/20 text-white'
                    : isOpen
                      ? 'text-slate-200 bg-white/[0.04]'
                      : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                )}
              >
                <CatIcon
                  size={15}
                  className={cn('shrink-0', hasActiveChild ? 'text-[var(--brand-primary)]' : 'text-slate-400')}
                />
                <span className="flex-1 text-left truncate">{cat.label}</span>
                {!isOpen && catBadge > 0 && (
                  <span className="bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center leading-tight">
                    {catBadge > 99 ? '99+' : catBadge}
                  </span>
                )}
                {!isOpen && hasActiveChild && catBadge === 0 && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--brand-primary)] shrink-0" />
                )}
                <ChevronDown
                  size={14}
                  className={cn(
                    'shrink-0 text-slate-500 transition-transform duration-150',
                    !isOpen && '-rotate-90'
                  )}
                />
              </button>

              {isOpen && (
                <div className="mt-0.5 ml-3 pl-2 border-l border-white/10 space-y-0.5">
                  {cat.items.map((item) => (
                    <MenuItem
                      key={item.path}
                      {...item}
                      badge={getItemBadge(item)}
                      collapsed={false}
                      compact
                    />
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </nav>

      {/* Popover flotante de categoría en modo sidebar colapsado */}
      {collapsed && popoverCat && (() => {
        const activePopoverCat = groupedCategories.find((c) => c.id === popoverCat.id)
        if (!activePopoverCat) return null
        return (
          <div
            role="menu"
            onMouseEnter={cancelClosePopover}
            onMouseLeave={scheduleClosePopover}
            style={{ top: `${popoverCat.top}px`, backgroundColor: brand.sidebar_bg }}
            className="fixed left-16 ml-2 w-60 rounded-xl shadow-[0_12px_32px_rgba(0,0,0,0.45)] border border-white/10 p-2 z-[9999]"
          >
            <div className="px-2.5 py-1.5 mb-1 border-b border-white/10 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {activePopoverCat.label}
            </div>
            <div className="space-y-0.5 max-h-72 overflow-y-auto">
              {activePopoverCat.items.map((item) => (
                <MenuItem
                  key={item.path}
                  {...item}
                  badge={getItemBadge(item)}
                  collapsed={false}
                  compact
                  onNavigate={() => setPopoverCat(null)}
                />
              ))}
            </div>
          </div>
        )
      })()}

      {/* V070.57 — Sin footer.
          El sidebar de CRMs profesionales/patrón premium se dedica 100% a
          navegación. La versión del producto vive en el UserMenu popup
          (top-right) — visible solo cuando el usuario explicitamente la
          consulta, sin contaminar la UI principal. */}
    </aside>
  )
}

export default memo(Sidebar)
