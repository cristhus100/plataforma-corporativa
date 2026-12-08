/**
 * Valida una ruta de redirección recibida del usuario (query, formulario).
 * Solo acepta rutas relativas del mismo sitio para evitar Open Redirect:
 * "/maquinaria" sí; "//evil.com", "https://evil.com", "/\evil.com" no.
 */
export function rutaSegura(valor, porDefecto = '/') {
  if (typeof valor !== 'string' || valor.length === 0 || valor.length > 512) return porDefecto
  if (!valor.startsWith('/')) return porDefecto
  if (valor.startsWith('//') || valor.startsWith('/\\')) return porDefecto
  if (/[\u0000-\u001F\u007F]/.test(valor)) return porDefecto
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(valor)) return porDefecto
  return valor
}
