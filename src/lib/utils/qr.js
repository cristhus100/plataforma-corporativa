/**
 * URL del QR único de cabina de una máquina (checklist + turno + tanqueo).
 *
 * El QR debe apuntar SIEMPRE al dominio oficial: si el panel se abre desde
 * una URL de despliegue de Vercel (p. ej. proyecto-abc123-equipo.vercel.app),
 * esa URL está protegida y el celular termina en el login de Vercel.
 * Orden de preferencia:
 *   1. NEXT_PUBLIC_SITE_URL (si no es localhost)
 *   2. NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL (la pone Vercel sola)
 *   3. el dominio desde el que se abre el panel
 */

const ENV_SITIO = process.env.NEXT_PUBLIC_SITE_URL || ''
const ENV_VERCEL_PROD = process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL || ''

/**
 * true si la URL es del computador local: un QR así apunta a "localhost"
 * y no abre desde un celular.
 */
export function esOrigenLocal(url) {
  if (!url) return false
  try {
    const { hostname } = new URL(url)
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]'
  } catch {
    return false
  }
}

function conProtocolo(dominio) {
  if (!dominio) return ''
  return /^https?:\/\//.test(dominio) ? dominio : `https://${dominio}`
}

/** Dominio que se usa en los QR (ver orden de preferencia arriba). */
export function dominioQr(origin, env = { sitio: ENV_SITIO, vercelProd: ENV_VERCEL_PROD }) {
  if (env.sitio && !esOrigenLocal(env.sitio)) return env.sitio.replace(/\/+$/, '')
  if (env.vercelProd) return conProtocolo(env.vercelProd).replace(/\/+$/, '')
  return (origin || '').replace(/\/+$/, '')
}

function urlQr(ruta, maquinariaId, origin, env) {
  const dominio = dominioQr(origin, env)
  if (!dominio || maquinariaId == null) return ''
  return `${dominio}/mantenimiento/${ruta}/${encodeURIComponent(maquinariaId)}`
}

/** QR de cada turno (operador): checklist + registro de turno + tanqueo. */
export function urlQrCabina(maquinariaId, origin, env) {
  return urlQr('checklist', maquinariaId, origin, env)
}

/** QR de mantenimiento (técnico): cambio de aceite y filtros. */
export function urlQrMantenimiento(maquinariaId, origin, env) {
  return urlQr('cambio-aceite', maquinariaId, origin, env)
}
