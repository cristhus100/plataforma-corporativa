/**
 * Rate limiter en memoria, por clave (IP + acción).
 *
 * Defensa adicional contra fuerza bruta en login/signup/reset.
 * No sustituye al rate limiting de Supabase Auth: en despliegues
 * serverless cada instancia mantiene su propio contador, por lo que
 * en Vercel el límite real es (instancia × max). Para límites
 * globales, complementar con Upstash Redis o el rate limit de Supabase.
 */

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
 * Registra un intento y responde si la clave superó el límite.
 *
 * @param {string} clave Identificador del cliente (p. ej. `login:1.2.3.4`)
 * @param {number} [max] Intentos permitidos por ventana
 * @param {number} [ventanaMs] Tamaño de la ventana en milisegundos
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

/** Reinicia el contador de una clave (p. ej. tras login exitoso). */
export function reiniciarLimite(clave) {
  intentos.delete(clave)
}

/** Solo para tests: vacía todos los contadores. */
export function _resetAll() {
  intentos.clear()
}
