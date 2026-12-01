/**
 * Definición centralizada del cuestionario de la Ficha Técnica para leads.
 */

export const DEFAULT_PROYECTOS_EMPRESA = [
  'Hacienda del Mar',
  'Illary',
  'La Ensenada',
  'Paracas',
  'Proyecto Comercial',
  'Puerto Madero',
  'Puerto Palmeras',
  'Puerto Vallarta',
]

export const FICHA_TECNICA_FIELDS = [
  {
    key: 'proyecto_interes',
    label: 'Proyecto de interés',
    pregunta: '¿Cuál de los proyectos de la empresa le interesa al cliente?',
    placeholder: 'Selecciona un proyecto...',
    type: 'select',
  },
  {
    key: 'necesidad_interes',
    label: 'Necesidad e interés del cliente',
    pregunta: '¿Cuál es el motivo por el cual busca adquirir el lote o propiedad?',
    placeholder: 'Ej: Construir vivienda para su familia, inversión a mediano plazo, negocio propio...',
    type: 'textarea',
    rows: 2,
  },
  {
    key: 'tipo_lote',
    label: 'Tipo de lote',
    pregunta: '¿Qué tipo de lote estás buscando? (Residencial, campestre, comercial, metraje aprox.)',
    placeholder: 'Ej: Lote residencial de 120 m² a 160 m², cerca a parque o en esquina...',
    type: 'textarea',
    rows: 2,
  },
  {
    key: 'uso_lote',
    label: 'Uso / Objetivo',
    pregunta: '¿Este lote es para ti, para tu familia o por inversión?',
    placeholder: 'Ej: Para vivienda propia / Para su familia / Para inversión y plusvalía...',
    type: 'textarea',
    rows: 2,
  },
  {
    key: 'ocupacion',
    label: 'Ocupación del prospecto',
    pregunta: '¿A qué se dedica el cliente?',
    placeholder: 'Ej: Comerciante independiente, ingeniero civil, docente, empresario...',
    type: 'text',
  },
  {
    key: 'capacidad_compra',
    label: 'Capacidad de compra (cuota inicial)',
    pregunta: '¿Cuál es el monto promedio de cuota inicial con el que cuenta el cliente?',
    placeholder: 'Ej: 5000',
    type: 'number',
    currency: 'S/',
  },
  {
    key: 'autonomia_decision',
    label: 'Autonomía de decisión',
    pregunta: '¿El prospecto es quien toma la decisión final de compra?',
    type: 'boolean_si_no',
    options: ['Sí', 'No'],
  },
  {
    key: 'ubicacion',
    label: 'Ubicación actual',
    pregunta: '¿En Arequipa o en qué departamento del Perú te encuentras? Especificar distrito.',
    placeholder: 'Ej: Arequipa - Distrito Cayma / Yanahuara / Lima - Surco...',
    type: 'textarea',
    rows: 2,
  },
  {
    key: 'otros_proyectos',
    label: 'Otros proyectos',
    pregunta: '¿Estás cotizando otros proyectos inmobiliarios?',
    placeholder: 'Ej: Sí, evaluando 2 opciones en la zona / No, es la primera opción que consulta...',
    type: 'textarea',
    rows: 2,
  },
  {
    key: 'plazo_compra',
    label: 'Plazo de compra',
    pregunta: '¿Para cuándo quisieras adquirir tu lote?',
    placeholder: 'Ej: Este mes / En 1 a 3 meses / Evaluando inicial o financiamiento...',
    type: 'textarea',
    rows: 2,
  },
]

/**
 * Formatea el valor de un campo de ficha técnica para mostrarlo en modo lectura.
 * @param {Object} field - Definición del campo.
 * @param {unknown} rawValue - Valor almacenado.
 * @returns {string}
 */
export function formatFichaFieldDisplay(field, rawValue) {
  if (rawValue === null || rawValue === undefined) return ''
  const str = String(rawValue).trim()
  if (!str) return ''
  if (field?.type === 'number') {
    const num = Number(str)
    if (Number.isFinite(num)) {
      const formatted = num.toLocaleString('es-PE', {
        minimumFractionDigits: num % 1 === 0 ? 0 : 2,
        maximumFractionDigits: 2,
      })
      return field.currency ? `${field.currency} ${formatted}` : formatted
    }
  }
  return str
}

/**
 * Calcula las estadísticas de llenado de la Ficha Técnica.
 * @param {Object} ficha - Objeto con las respuestas de la ficha técnica.
 * @returns {{ completedCount: number, total: number, isComplete: boolean, percentage: number, pendingKeys: string[], completedKeys: string[] }}
 */
export function getFichaTecnicaStats(ficha) {
  const total = FICHA_TECNICA_FIELDS.length
  if (!ficha || typeof ficha !== 'object') {
    return {
      completedCount: 0,
      total,
      isComplete: false,
      percentage: 0,
      pendingKeys: FICHA_TECNICA_FIELDS.map(f => f.key),
      completedKeys: [],
    }
  }

  const completedKeys = FICHA_TECNICA_FIELDS.filter(f => {
    const val = ficha[f.key]
    if (val === null || val === undefined) return false
    return String(val).trim().length > 0
  }).map(f => f.key)

  const pendingKeys = FICHA_TECNICA_FIELDS.filter(f => !completedKeys.includes(f.key)).map(f => f.key)
  const completedCount = completedKeys.length

  return {
    completedCount,
    total,
    isComplete: completedCount === total,
    percentage: Math.round((completedCount / total) * 100),
    pendingKeys,
    completedKeys,
  }
}
