/**
 * URL del QR único de cabina de una máquina (checklist + turno + tanqueo).
 * Se arma con el dominio desde el que se abre el panel.
 */
export function urlQrCabina(maquinariaId, origin) {
  if (!origin || maquinariaId == null) return ''
  return `${origin.replace(/\/+$/, '')}/mantenimiento/checklist/${encodeURIComponent(maquinariaId)}`
}

/**
 * true si el panel está abierto en el computador local: un QR generado
 * así apunta a "localhost" y no abre desde un celular.
 */
export function esOrigenLocal(origin) {
  if (!origin) return false
  try {
    const { hostname } = new URL(origin)
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]'
  } catch {
    return false
  }
}
