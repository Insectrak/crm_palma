/**
 * Catálogo centralizado de elementos del menú lateral izquierdo (Sidebar)
 * y helpers de visibilidad por rol / permisos.
 *
 * Convención en `auth.roles.permissions`:
 *   - `menu.<key>` ausente (`undefined`) -> comportamiento automático por permisos/rol.
 *   - `menu.<key> === true`             -> mostrar explícitamente el ítem en el menú.
 *   - `menu.<key> === false`            -> ocultar explícitamente el ítem en el menú.
 *
 * Admin legacy (`role === 'admin'`) y roles con `_all === true` mantienen acceso total.
 */

export const SIDEBAR_CATEGORIES = [
  { id: 'direct', label: 'Accesos Directos', collapsible: false },
  { id: 'comercial', label: 'Operación Comercial', collapsible: true },
  { id: 'finanzas_legal', label: 'Lotes, Legal y Finanzas', collapsible: true },
  { id: 'equipo', label: 'Supervisión y Equipo', collapsible: true },
  { id: 'cartera', label: 'Distribución y Cartera', collapsible: true },
  { id: 'marketing_sistema', label: 'Marketing, Reportes y Sistema', collapsible: true },
]

export const SIDEBAR_MENU_ITEMS = [
  // ── Accesos directos (uso diario frecuente) ──────────────────
  { key: 'inicio', label: 'Inicio', path: '/dashboard', group: 'daily', category: 'direct', permissionKey: null, roles: null },
  { key: 'leads', label: 'Leads', path: '/leads', group: 'daily', category: 'direct', permissionKey: 'leads.view', roles: null },
  { key: 'agenda', label: 'Agenda', path: '/agenda', group: 'daily', category: 'direct', permissionKey: 'agenda.view', roles: null },
  { key: 'chat', label: 'Chat', path: '/chat', group: 'daily', category: 'direct', permissionKey: 'chat.view', roles: null },

  // ── Operación Comercial ──────────────────────────────────────
  { key: 'leads_recuperados', label: 'Leads Recuperados', path: '/leads-recuperados', group: 'daily', category: 'comercial', permissionKey: 'leads.view', roles: null },
  { key: 'movilidad', label: 'Control Movilidad', path: '/movilidad', group: 'daily', category: 'comercial', permissionKey: 'agenda.view', roles: null },
  { key: 'inventario_lotes', label: 'Inventario & Cotizador', path: '/inventario-lotes', group: 'daily', category: 'comercial', permissionKey: 'leads.view', roles: null },
  { key: 'llamadas', label: 'Llamadas', path: '/llamadas', group: 'daily', category: 'comercial', permissionKey: 'llamadas.view', roles: null },
  { key: 'recursos', label: 'Recursos', path: '/recursos', group: 'daily', category: 'comercial', permissionKey: null, roles: null },

  // ── Lotes, Legal y Finanzas ──────────────────────────────────
  { key: 'gestion_lotes', label: 'Gestión de Lotes', path: '/gestion-lotes', group: 'mgmt', category: 'finanzas_legal', permissionKey: null, roles: ['admin'], adminOnly: true },
  { key: 'bandeja_legal', label: 'Bandeja Legal', path: '/bandeja-legal', group: 'mgmt', category: 'finanzas_legal', permissionKey: 'legal.review', roles: ['admin', 'supervisor'] },
  { key: 'comisiones', label: 'Comisiones', path: '/comisiones', group: 'mgmt', category: 'finanzas_legal', permissionKey: 'gerencia.comisiones', roles: ['admin'], adminOnly: true },
  { key: 'libro_reclamaciones', label: 'Libro Reclamaciones', path: '/libro-reclamaciones', group: 'mgmt', category: 'finanzas_legal', permissionKey: 'config.manage', roles: ['admin', 'supervisor'] },

  // ── Supervisión y Equipo ─────────────────────────────────────
  { key: 'supervision_control', label: 'Supervisión y Control', path: '/supervision-control', group: 'mgmt', category: 'equipo', permissionKey: null, roles: ['admin'], adminOnly: true },
  { key: 'dashboard_jefatura', label: 'Panel Jefatura', path: '/dashboard-jefatura', group: 'mgmt', category: 'equipo', permissionKey: 'dashboards.view', roles: ['admin', 'supervisor'], requiresJefaturaFlag: true },
  { key: 'evaluacion_crm', label: 'Gestión de Asesores CRM', path: '/evaluacion-crm', group: 'mgmt', category: 'equipo', permissionKey: 'leads.view', roles: null },
  { key: 'metas', label: 'Metas', path: '/metas', group: 'mgmt', category: 'equipo', permissionKey: 'metas.view', roles: ['admin', 'supervisor'] },

  // ── Distribución y Cartera ───────────────────────────────────
  { key: 'asignacion', label: 'Asignación', path: '/asignacion', group: 'mgmt', category: 'cartera', permissionKey: null, roles: ['admin'], adminOnly: true },
  { key: 'rotacion', label: 'Reparto leads', path: '/rotacion', group: 'mgmt', category: 'cartera', permissionKey: 'rotacion.manage', roles: ['admin'] },
  { key: 'bolsa_tmk', label: 'Bolsa TMK', path: '/reciclaje-tmk', group: 'mgmt', category: 'cartera', permissionKey: 'leads.manage', roles: ['admin', 'supervisor'] },
  { key: 'carga_masiva', label: 'Carga Masiva', path: '/carga-masiva', group: 'daily', category: 'cartera', permissionKey: 'carga_masiva.use', roles: null },
  { key: 'papelera_leads', label: 'Papelera Leads', path: '/leads-inactivos', group: 'mgmt', category: 'cartera', permissionKey: 'leads.delete', roles: ['admin'] },
  { key: 'historicos', label: 'Histórico', path: '/historicos', group: 'mgmt', category: 'cartera', permissionKey: 'historicos.view', roles: ['admin'] },

  // ── Marketing, Reportes y Sistema ────────────────────────────
  { key: 'reportes', label: 'Reportes', path: '/reportes', group: 'mgmt', category: 'marketing_sistema', permissionKey: 'reportes.view', roles: null },
  { key: 'reportes_especiales', label: 'Reportería Especial', path: '/reportes-especiales', group: 'mgmt', category: 'marketing_sistema', permissionKey: null, roles: ['admin'], adminOnly: true },
  { key: 'estrategias_roi', label: 'ROI y Estrategias', path: '/estrategias-roi', group: 'mgmt', category: 'marketing_sistema', permissionKey: 'dashboards.view', roles: ['admin', 'supervisor'] },
  { key: 'estrategias_externas', label: 'Estrategias externas', path: '/estrategias-externas', group: 'mgmt', category: 'marketing_sistema', permissionKey: 'dashboards.view', roles: ['admin', 'supervisor'] },
  { key: 'leads_campanas', label: 'Leads Campañas', path: '/leads-campanas', group: 'mgmt', category: 'marketing_sistema', permissionKey: null, roles: ['admin'], adminOnly: true },
  { key: 'formularios', label: 'Formularios', path: '/formularios', group: 'mgmt', category: 'marketing_sistema', permissionKey: 'formularios.manage', roles: ['admin', 'supervisor'] },
  { key: 'integraciones', label: 'Integraciones', path: '/integraciones', group: 'mgmt', category: 'marketing_sistema', permissionKey: 'integraciones.manage', roles: ['admin'] },

  // ── Ocultos del menú ─────────────────────────────────────────
  { key: 'dashboards', label: 'Dashboards', path: '/dashboards', group: 'mgmt', category: 'marketing_sistema', permissionKey: 'dashboards.view', roles: ['admin', 'supervisor'], hidden: true },
  { key: 'rendimiento_ads', label: 'Rendimiento de Ads', path: '/rendimiento-ads', group: 'mgmt', category: 'marketing_sistema', permissionKey: 'dashboards.view', roles: ['admin', 'supervisor'], hidden: true },
]

export function groupMenuItemsByCategory(items = []) {
  return SIDEBAR_CATEGORIES.map((cat) => ({
    ...cat,
    items: items.filter((item) => item.category === cat.id),
  })).filter((cat) => cat.items.length > 0)
}

export const MENU_PERM_PREFIX = 'menu.'

export function getMenuPermKey(itemKey) {
  return `${MENU_PERM_PREFIX}${itemKey}`
}

export const MENU_ITEM_LABELS = Object.fromEntries(
  SIDEBAR_MENU_ITEMS.map((item) => [getMenuPermKey(item.key), item.label])
)

/**
 * Calcula la visibilidad automática (sin overrides `menu.*`) de un ítem del sidebar.
 */
export function getDefaultMenuItemVisibility(
  item,
  { role = 'asesor', perms = {}, hasCustomRole = false, jefaturaAcceso = false } = {}
) {
  if (role === 'admin' || perms._all === true) return true
  if (item.adminOnly) return false
  if (item.requiresJefaturaFlag) return Boolean(jefaturaAcceso)
  if (hasCustomRole) {
    if (!item.permissionKey) return true
    return perms[item.permissionKey] === true
  }
  return !item.roles || item.roles.includes(role)
}

/**
 * Determina si un ítem del menú lateral debe mostrarse al usuario autenticado.
 * Prioriza el override explícito `permissions['menu.<key>']` cuando existe.
 */
export function isMenuItemVisible(item, user, { jefaturaAcceso = false } = {}) {
  if (!user || !item || item.hidden) return false
  const role = user.role || 'asesor'
  const perms = user.permissions || {}
  if (role === 'admin' || perms._all === true) return true

  const override = perms[getMenuPermKey(item.key)]
  if (override === false) return false
  if (override === true) return true

  const hasCustomRole =
    user.role_id != null ||
    (perms && Object.keys(perms).length > 0)

  return getDefaultMenuItemVisibility(item, {
    role,
    perms,
    hasCustomRole,
    jefaturaAcceso,
  })
}

/**
 * Estima la visibilidad por defecto en el editor de Roles (sin usuario concreto).
 */
export function getRoleEditorDefaultVisibility(item, roleName, perms = {}) {
  if (!item || item.hidden) return false
  if (roleName === 'admin' || perms._all === true) return true
  if (item.adminOnly) return false
  if (item.requiresJefaturaFlag) return roleName === 'supervisor' && perms[item.permissionKey] === true

  const hasExplicitModulePerms = Object.entries(perms).some(
    ([k, v]) => !k.startsWith(MENU_PERM_PREFIX) && !k.startsWith('field.') && v === true
  )
  const isLegacyNamedRole = roleName === 'supervisor' || roleName === 'asesor'
  if (hasExplicitModulePerms || !isLegacyNamedRole) {
    if (!item.permissionKey) return true
    return perms[item.permissionKey] === true
  }
  return !item.roles || item.roles.includes(roleName)
}

/**
 * Devuelve la primera ruta visible en el menú lateral para el usuario.
 * Útil como fallback si "Inicio" (/dashboard) fue ocultado para su rol.
 */
export function getFirstAccessibleMenuPath(user, options = {}) {
  const first = SIDEBAR_MENU_ITEMS.find((item) => isMenuItemVisible(item, user, options))
  return first?.path || '/dashboard'
}
