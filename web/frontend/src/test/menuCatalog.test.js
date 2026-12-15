import { describe, it, expect } from 'vitest'
import {
  SIDEBAR_MENU_ITEMS,
  getMenuPermKey,
  isMenuItemVisible,
  getFirstAccessibleMenuPath,
  groupMenuItemsByCategory,
} from '@/lib/menuCatalog'

const getItem = (key) => SIDEBAR_MENU_ITEMS.find((i) => i.key === key)

describe('menuCatalog', () => {
  it('mantiene comportamiento por defecto sin overrides menu.*', () => {
    const supervisor = {
      role: 'supervisor',
      role_id: 2,
      permissions: {
        'leads.view': true,
        'dashboards.view': true,
        'reportes.view': true,
      },
    }
    expect(isMenuItemVisible(getItem('inicio'), supervisor)).toBe(true)
    expect(isMenuItemVisible(getItem('leads'), supervisor)).toBe(true)
    expect(isMenuItemVisible(getItem('dashboards'), supervisor)).toBe(false)
    expect(isMenuItemVisible(getItem('rendimiento_ads'), supervisor)).toBe(false)
    expect(isMenuItemVisible(getItem('estrategias_externas'), supervisor)).toBe(true)
    expect(isMenuItemVisible(getItem('gestion_lotes'), supervisor)).toBe(false)
    expect(isMenuItemVisible(getItem('rotacion'), supervisor)).toBe(false)
  })

  it('permite ocultar explícitamente elementos del menú izquierdo con menu.<key>: false', () => {
    const supervisor = {
      role: 'supervisor',
      role_id: 2,
      permissions: {
        'leads.view': true,
        'dashboards.view': true,
        [getMenuPermKey('estrategias_externas')]: false,
        [getMenuPermKey('inicio')]: false,
      },
    }
    expect(isMenuItemVisible(getItem('dashboards'), supervisor)).toBe(false)
    expect(isMenuItemVisible(getItem('rendimiento_ads'), supervisor)).toBe(false)
    expect(isMenuItemVisible(getItem('estrategias_externas'), supervisor)).toBe(false)
    expect(isMenuItemVisible(getItem('inicio'), supervisor)).toBe(false)
    expect(getFirstAccessibleMenuPath(supervisor)).toBe('/leads')
  })

  it('permite mostrar explícitamente elementos con menu.<key>: true', () => {
    const custom = {
      role: 'asesor',
      role_id: 5,
      permissions: {
        'leads.view': true,
        [getMenuPermKey('historicos')]: true,
      },
    }
    expect(isMenuItemVisible(getItem('historicos'), custom)).toBe(true)
    expect(isMenuItemVisible(getItem('reportes'), custom)).toBe(false)
  })

  it('admin y _all mantienen visibilidad total', () => {
    const adminUser = {
      role: 'admin',
      permissions: { _all: true, [getMenuPermKey('leads')]: false },
    }
    expect(isMenuItemVisible(getItem('leads'), adminUser)).toBe(true)
    expect(isMenuItemVisible(getItem('gestion_lotes'), adminUser)).toBe(true)
    expect(isMenuItemVisible(getItem('dashboards'), adminUser)).toBe(false)
    expect(isMenuItemVisible(getItem('rendimiento_ads'), adminUser)).toBe(false)
  })

  it('agrupa ítems visibles por categoría sin categorías vacías', () => {
    const adminVisible = SIDEBAR_MENU_ITEMS.filter((it) =>
      isMenuItemVisible(it, { role: 'admin', permissions: { _all: true } })
    )
    const groups = groupMenuItemsByCategory(adminVisible)
    expect(groups.map((g) => g.id)).toEqual([
      'direct',
      'comercial',
      'finanzas_legal',
      'equipo',
      'cartera',
      'marketing_sistema',
    ])
    expect(groups.find((g) => g.id === 'direct').items.map((i) => i.key)).toEqual([
      'inicio',
      'leads',
      'agenda',
      'chat',
    ])
  })
})
