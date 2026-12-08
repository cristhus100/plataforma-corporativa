// Utilidades para Server Actions. SIN 'use server' a propósito: lo que se
// exporta de un archivo 'use server' queda expuesto como endpoint público.

/**
 * Convierte el error de una función RPC de Postgres en un Error para el
 * usuario. Los RAISE EXCEPTION de nuestras funciones (código P0001) y la
 * falta de permisos (42501) traen mensajes en español pensados para mostrar;
 * cualquier otro error se registra y se responde con un mensaje genérico.
 */
export function errorDeRpc(error, contexto = 'rpc') {
  if (error?.code === 'P0001' || error?.code === '42501') {
    return new Error(error.message)
  }
  console.error(`[${contexto}]`, error)
  return new Error('No se pudo completar la operación. Intenta de nuevo.')
}

/**
 * Lee un texto JSON y lo valida contra un esquema Zod (p. ej. ítems de
 * factura o líneas de comprobante). Lanza Error con un mensaje legible.
 */
export function leerJsonValidado(texto, schema, nombre = 'datos') {
  let valor
  try {
    valor = typeof texto === 'string' ? JSON.parse(texto) : texto
  } catch {
    throw new Error(`Formato inválido en ${nombre}`)
  }
  const resultado = schema.safeParse(valor)
  if (!resultado.success) {
    const issue = resultado.error.issues[0]
    const fila = typeof issue.path[0] === 'number' ? `Fila ${issue.path[0] + 1}: ` : ''
    throw new Error(`${fila}${issue.message}`)
  }
  return resultado.data
}
