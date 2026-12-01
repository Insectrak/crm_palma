import { describe, it, expect } from 'vitest'
import {
  DEFAULT_PROYECTOS_EMPRESA,
  FICHA_TECNICA_FIELDS,
  formatFichaFieldDisplay,
  getFichaTecnicaStats,
} from '@/lib/fichaTecnica'

describe('fichaTecnica', () => {
  it('incluye las 10 preguntas de perfilamiento inmobiliario', () => {
    const keys = FICHA_TECNICA_FIELDS.map(f => f.key)
    expect(keys).toEqual([
      'proyecto_interes',
      'necesidad_interes',
      'tipo_lote',
      'uso_lote',
      'ocupacion',
      'capacidad_compra',
      'autonomia_decision',
      'ubicacion',
      'otros_proyectos',
      'plazo_compra',
    ])
    expect(DEFAULT_PROYECTOS_EMPRESA.length).toBeGreaterThan(0)
  })

  it('calcula completitud considerando campos de texto, selector, Sí/No y numérico', () => {
    const emptyStats = getFichaTecnicaStats(null)
    expect(emptyStats.total).toBe(10)
    expect(emptyStats.completedCount).toBe(0)
    expect(emptyStats.isComplete).toBe(false)

    const partialStats = getFichaTecnicaStats({
      proyecto_interes: 'Illary',
      autonomia_decision: 'Sí',
      capacidad_compra: 5000,
    })
    expect(partialStats.completedCount).toBe(3)
    expect(partialStats.isComplete).toBe(false)
    expect(partialStats.percentage).toBe(30)

    const fullStats = getFichaTecnicaStats({
      proyecto_interes: 'Puerto Palmeras',
      necesidad_interes: 'Vivienda familiar',
      tipo_lote: 'Residencial 140 m2',
      uso_lote: 'Para su familia',
      ocupacion: 'Comerciante',
      capacidad_compra: 8500,
      autonomia_decision: 'No',
      ubicacion: 'Arequipa - Cayma',
      otros_proyectos: 'No',
      plazo_compra: 'Este mes',
    })
    expect(fullStats.completedCount).toBe(10)
    expect(fullStats.isComplete).toBe(true)
    expect(fullStats.percentage).toBe(100)
  })

  it('formatea capacidad_compra con símbolo de moneda', () => {
    const capField = FICHA_TECNICA_FIELDS.find(f => f.key === 'capacidad_compra')
    expect(formatFichaFieldDisplay(capField, 5000)).toContain('S/')
    expect(formatFichaFieldDisplay(capField, '5000')).toContain('5')
  })
})
