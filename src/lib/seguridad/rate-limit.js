/**
 * Límite de intentos por clave (acción + IP).
 *
 * - `limiteGlobal()` / `reiniciarLimiteGlobal()` (solo servidor): contador
 *   en Postgres (`consumir_limite`, migración 14), compartido por todas las
 *   instancias serverless de Vercel. La clave se guarda como SHA-256: la
 *   base nunca ve la IP.
 * - Si la base no responde (o falta la service role en local), se usa el
 *   contador en memoria de este módulo como respaldo, para no bloquear el
 *   login por una falla del limitador.
 */

import { createHash } from 'node:crypto'

const MAX_ENTRADAS = 10_000

/** @type {Map<string, { count: number, resetAt: number }>} */
const intentos = new Map()

function purgar(ahora) {
  if (intentos.size < MAX_ENTRADAS) return
  for (const [k, v] of intentos) {
    if (v.resetAt < ahora) intentos.delete(k)
  }
}

/**
 * Contador en memoria (por instancia). Respaldo de `limiteGlobal`.
 * @returns {boolean} `true` si el límite fue excedido
 */
export function limiteExcedido(clave, max = 10, ventanaMs = 60_000) {
  const ahora = Date.now()
  purgar(ahora)

  const registro = intentos.get(clave)
  if (!registro || registro.resetAt < ahora) {
    intentos.set(clave, { count: 1, resetAt: ahora + ventanaMs })
    return false
  }

  registro.count += 1
  return registro.count > max
}

/** Reinicia el contador en memoria de una clave. */
export function reiniciarLimite(clave) {
  intentos.delete(clave)
}

/** Solo para tests: vacía todos los contadores en memoria. */
export function _resetAll() {
  intentos.clear()
}

/** SHA-256 de la clave: lo que se guarda en la base (sin IPs en claro). */
export function hashClave(clave) {
  return createHash('sha256').update(String(clave)).digest('hex')
}

async function clienteServicio() {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) return null
  const { createServiceClient } = await import('@/lib/supabase/service')
  return createServiceClient()
}

/**
 * Registra un intento en el contador global y responde si se superó el
 * límite. Si el contador global falla, usa el de memoria.
 *
 * @param {string} clave p. ej. `login:1.2.3.4`
 * @param {number} max intentos permitidos por ventana
 * @param {number} ventanaMs tamaño de la ventana en milisegundos
 * @returns {Promise<boolean>} `true` si el límite fue excedido
 */
export async function limiteGlobal(clave, max = 10, ventanaMs = 60_000) {
  const enMemoria = limiteExcedido(clave, max, ventanaMs)
  try {
    const supabase = await clienteServicio()
    if (!supabase) return enMemoria
    const { data, error } = await supabase.rpc('consumir_limite', {
      p_clave: hashClave(clave),
      p_max: max,
      p_ventana_seg: Math.max(1, Math.ceil(ventanaMs / 1000)),
    })
    if (error) throw error
    // Bloquea si cualquiera de los dos contadores lo indica
    return data === true || enMemoria
  } catch (err) {
    console.error('[rate-limit] contador global no disponible:', err?.message || err)
    return enMemoria
  }
}

/** Reinicia la clave en ambos contadores (p. ej. tras un login exitoso). */
export async function reiniciarLimiteGlobal(clave) {
  reiniciarLimite(clave)
  try {
    const supabase = await clienteServicio()
    if (!supabase) return
    await supabase.rpc('reiniciar_limite', { p_clave: hashClave(clave) })
  } catch (err) {
    console.error('[rate-limit] no se pudo reiniciar el contador global:', err?.message || err)
  }
}

/** IP del cliente según las cabeceras del proxy de Vercel. */
export function ipDeCabeceras(h) {
  return h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'desconocida'
}
