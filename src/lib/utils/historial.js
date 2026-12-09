/**
 * El historial de trabajadores lo puede leer cualquier usuario con sesión.
 * Esta función reemplaza el valor de los campos sensibles en una descripción
 * del tipo `Campo: "antes" → "después" | Otro: ...` por "(actualizado)".
 */
const CAMPOS_SENSIBLES = ['salario', 'banco', 'tipo de cuenta', 'número de cuenta', 'numero de cuenta']

export function ocultarDatosSensibles(descripcion) {
  if (typeof descripcion !== 'string') return ''
  return descripcion
    .split(' | ')
    .map((parte) => {
      const i = parte.indexOf(':')
      if (i < 0) return parte
      const campo = parte.slice(0, i).trim()
      return CAMPOS_SENSIBLES.includes(campo.toLowerCase()) ? `${campo}: (actualizado)` : parte
    })
    .join(' | ')
}
