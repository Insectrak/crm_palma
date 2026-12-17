import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

/**
 * Combina clases CSS con soporte para Tailwind — elimina conflictos de clases.
 */
export function cn(...inputs) {
  return twMerge(clsx(inputs))
}

/**
 * Formatea una fecha ISO a formato legible en español peruano (DD/MM/YYYY).
 * IMPORTANTE: No usar new Date("YYYY-MM-DD") porque JavaScript lo interpreta
 * como UTC midnight, que en Perú (UTC-5) se convierte al día anterior.
 * Usa parsing manual de strings para evitar problemas de timezone.
 */
export function formatDate(dateString) {
  if (!dateString) return null
  try {
    const s = String(dateString).trim()
    // Formato YYYY-MM-DD (de la API/DB) → DD/MM/YYYY
    const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (isoMatch) {
      return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`
    }
    // Formato DD/MM/YYYY ya listo
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) return s
    // Fallback: intentar con Date pero añadir T12:00 para evitar timezone shift
    const date = new Date(s.length === 10 ? s + 'T12:00:00' : s)
    if (isNaN(date.getTime())) return null
    const dd = String(date.getDate()).padStart(2, '0')
    const mm = String(date.getMonth() + 1).padStart(2, '0')
    const yyyy = date.getFullYear()
    return `${dd}/${mm}/${yyyy}`
  } catch {
    return null
  }
}

/**
 * Formatea un string ISO "YYYY-MM-DDTHH:MM" a "DD/MM/YYYY HH:MM".
 * Si no incluye hora, delega a formatDate para retornar solo la fecha.
 */
export function formatDateTime(dateString) {
  if (!dateString) return null
  try {
    const s = String(dateString).trim()
    // Formato con hora: "YYYY-MM-DDTHH:MM" o "YYYY-MM-DD HH:MM"
    const dtMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/)
    if (dtMatch) {
      return `${dtMatch[3]}/${dtMatch[2]}/${dtMatch[1]} ${dtMatch[4]}:${dtMatch[5]}`
    }
    return formatDate(s)
  } catch {
    return null
  }
}

/**
 * Retorna las clases de color del badge según el estado del documento.
 * pendiente=amarillo, procesado=verde, error=rojo
 */
export function getStatusColor(estado) {
  switch (estado?.toLowerCase()) {
    case 'procesado':
      return 'bg-green-100 text-green-800 border border-green-200'
    case 'pendiente':
      return 'bg-yellow-100 text-yellow-800 border border-yellow-200'
    case 'error':
      return 'bg-red-100 text-red-800 border border-red-200'
    default:
      return 'bg-gray-100 text-gray-600 border border-gray-200'
  }
}

/**
 * Retorna la fecha de hoy en formato 'YYYY-MM-DD' en la zona horaria del CRM (America/Lima).
 */
export function getTodayDateString() {
  try {
    return new Date().toLocaleString('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
  } catch {
    const d = new Date()
    const year = d.getFullYear()
    const month = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }
}

/**
 * Normaliza un timestamp ISO o de Postgres ('2026-12-16 14:00:00+00' / sin TZ) a Date.
 * Si no trae zona horaria, se asume America/Lima (-05:00).
 */
export function parseLimaDate(iso) {
  if (!iso) return null
  const s = String(iso).trim()
  if (!s) return null
  let norm = s.replace(' ', 'T')
  const hasTz = /[Zz]$|[+-]\d{2}(:\d{2})?$/.test(norm)
  if (hasTz) {
    norm = norm.replace(/([+-]\d{2})$/, '$1:00')
  } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(norm)) {
    norm = `${norm}-05:00`
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(norm)) {
    norm = `${norm}T12:00:00-05:00`
  }
  const d = new Date(norm)
  return Number.isNaN(d.getTime()) ? null : d
}

/**
 * Convierte el valor de un input `datetime-local` ('YYYY-MM-DDTHH:mm') a ISO con offset Lima (-05:00).
 */
export function limaLocalToIso(localValue) {
  if (!localValue) return null
  const s = String(localValue).trim()
  if (!s) return null
  if (/[Zz]$|[+-]\d{2}(:\d{2})?$/.test(s)) return s
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return `${s}:00-05:00`
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(s)) return `${s}-05:00`
  return s
}

/**
 * Convierte cualquier timestamp ISO a 'YYYY-MM-DDTHH:mm' en zona horaria America/Lima.
 */
export function isoToLimaLocalInput(iso) {
  const d = parseLimaDate(iso)
  if (!d) return ''
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d)
    const map = Object.fromEntries(parts.filter(p => p.type !== 'literal').map(p => [p.type, p.value]))
    const hr = map.hour === '24' ? '00' : map.hour
    return `${map.year}-${map.month}-${map.day}T${hr}:${map.minute}`
  } catch {
    return ''
  }
}

/**
 * Retorna mañana a la hora indicada en formato 'YYYY-MM-DDTHH:mm' (America/Lima).
 */
export function tomorrowLimaLocalInput(hour = 10, minute = 0) {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000)
  const datePart = tomorrow.toLocaleString('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  return `${datePart}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

/**
 * Formatea un timestamp en zona horaria America/Lima (es-PE).
 */
export function formatLimaDateTime(iso, options = {}) {
  const d = parseLimaDate(iso)
  if (!d) return '—'
  return d.toLocaleString('es-PE', {
    timeZone: 'America/Lima',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...options,
  })
}

/**
 * Retorna { date: 'DD/MM/YY', time: 'HH:MM' } en zona horaria America/Lima.
 */
export function formatLimaDateParts(iso) {
  const d = parseLimaDate(iso)
  if (!d) return null
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Lima',
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d)
    const map = Object.fromEntries(parts.filter(p => p.type !== 'literal').map(p => [p.type, p.value]))
    const hr = map.hour === '24' ? '00' : map.hour
    return { date: `${map.day}/${map.month}/${map.year}`, time: `${hr}:${map.minute}` }
  } catch {
    return null
  }
}

