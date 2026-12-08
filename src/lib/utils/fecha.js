/**
 * Utilidades de fecha en hora de Colombia (America/Bogota, UTC-5).
 *
 * `new Date().toISOString()` devuelve la fecha en UTC: después de las
 * 7:00 p. m. en Colombia ya es "mañana" en UTC. Para registros diarios
 * (checklist, horómetro, kilometraje) siempre usar estas funciones.
 */

const formato = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Bogota',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Fecha de hoy en Colombia como 'YYYY-MM-DD'. */
export function hoyColombia(ahora = new Date()) {
  return formato.format(ahora)
}

/** Días completos entre dos fechas 'YYYY-MM-DD' (b - a). */
export function diasEntre(a, b) {
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)
  return Math.round(ms / 86_400_000)
}

/** Suma (o resta) días a una fecha 'YYYY-MM-DD' y devuelve 'YYYY-MM-DD'. */
export function sumarDias(fecha, dias) {
  const d = new Date(`${fecha}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

/**
 * Valida una fecha de registro de turno: no futura y como máximo
 * `maxDiasAtras` días en el pasado (hora Colombia).
 * @returns {string|null} mensaje de error o null si es válida
 */
export function validarFechaTurno(fecha, maxDiasAtras = 7, ahora = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha ?? '') || Number.isNaN(Date.parse(`${fecha}T00:00:00Z`))) {
    return 'Fecha inválida'
  }
  const diff = diasEntre(fecha, hoyColombia(ahora))
  if (diff < 0) return 'La fecha no puede ser futura'
  if (diff > maxDiasAtras) return `La fecha no puede tener más de ${maxDiasAtras} días`
  return null
}
