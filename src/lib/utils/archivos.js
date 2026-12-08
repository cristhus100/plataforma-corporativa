/**
 * Extensión segura de un nombre de archivo: minúsculas, solo [a-z0-9],
 * máximo 10 caracteres. Si no hay una válida devuelve 'bin'.
 */
export function extensionSegura(nombre) {
  const partes = String(nombre ?? '').split('.')
  if (partes.length < 2) return 'bin'
  const ext = partes.pop().toLowerCase()
  return /^[a-z0-9]{1,10}$/.test(ext) ? ext : 'bin'
}

/**
 * Ruta única para subir un archivo a Storage: `<carpeta>/<marca>-<azar>.<ext>`.
 * Se llama desde manejadores de eventos (no durante el render).
 */
export function rutaArchivoUnica(carpeta, nombreOriginal) {
  const azar = Math.random().toString(36).slice(2, 8)
  const base = String(carpeta ?? '').replace(/^\/+|\/+$/g, '')
  return `${base ? `${base}/` : ''}${Date.now()}-${azar}.${extensionSegura(nombreOriginal)}`
}
