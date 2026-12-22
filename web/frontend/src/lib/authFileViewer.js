import api from '@/lib/api'

/**
 * Abre o descarga un archivo o vista HTML protegida por JWT usando el cliente
 * Axios autenticado (`api`), creando un Blob URL temporal en el navegador.
 */
export async function openAuthenticatedFile(url, { html = false, filename = 'documento' } = {}) {
  const res = await api.get(url, {
    responseType: html ? 'text' : 'blob',
  })
  let mime = html
    ? 'text/html;charset=utf-8'
    : (res.headers?.['content-type'] || 'application/octet-stream')
  if (!html && (!mime || mime === 'application/octet-stream') && String(filename || '').toLowerCase().endsWith('.pdf')) {
    mime = 'application/pdf'
  }
  const blob = new Blob([res.data], { type: mime })
  const blobUrl = window.URL.createObjectURL(blob)
  const win = window.open(blobUrl, '_blank', 'noopener,noreferrer')
  if (!win) {
    const a = document.createElement('a')
    a.href = blobUrl
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
  }
  setTimeout(() => window.URL.revokeObjectURL(blobUrl), 60_000)
}
