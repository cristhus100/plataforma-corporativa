// Utilidades compartidas por las Server Actions.
// SIN 'use server' a propósito: todo lo que exporta un archivo 'use server'
// queda publicado como endpoint que cualquiera puede invocar. Estas funciones
// solo deben llamarse desde otras acciones del servidor.

import { createClient } from '@/lib/supabase/server'

/**
 * Verifica que el usuario actual esté autenticado y tenga rol de admin.
 * @returns {Promise<{ supabase, user }>}
 */
export async function verificarAdmin() {
  const supabase = await createClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) throw new Error('Tu sesión expiró. Vuelve a iniciar sesión.')

  const { data: perfil } = await supabase
    .from('perfiles')
    .select('rol')
    .eq('user_id', user.id)
    .single()

  if (!perfil || perfil.rol !== 'admin') throw new Error('Se requiere rol de administrador')
  return { supabase, user }
}

// Errores de Postgres/PostgREST que se pueden explicar al usuario sin
// revelar nombres de tablas, columnas ni restricciones.
const MENSAJES_BD = {
  '23505': 'Ya existe un registro con esos datos.',
  '23503': 'No se puede completar: el registro está relacionado con otros datos.',
  '23514': 'Algún valor está fuera del rango permitido.',
  '23502': 'Falta un dato obligatorio.',
  '22P02': 'Algún dato tiene un formato inválido.',
  '22001': 'Algún texto es demasiado largo.',
  '42501': 'No tienes permiso para esta acción.',
  'PGRST116': 'No se encontró el registro.',
}

/**
 * Convierte un error en la respuesta de una Server Action.
 * - Errores lanzados por nuestro código (`new Error('...')`): se muestra el
 *   mensaje, que ya está pensado para el usuario.
 * - Mensajes de negocio de nuestras funciones de Postgres (P0001): se muestran.
 * - Cualquier otro error de base de datos: mensaje genérico (el detalle
 *   técnico queda en el log del servidor).
 */
export async function formatearError(err) {
  console.error('[ServerAction]', err)
  return { error: mensajeParaUsuario(err) }
}

export function mensajeParaUsuario(err) {
  const codigo = err && typeof err === 'object' ? err.code : undefined
  if (codigo) {
    if (codigo === 'P0001' && err.message) return err.message
    return MENSAJES_BD[codigo] || 'No se pudo completar la operación. Intenta de nuevo.'
  }
  if (err instanceof Error && err.message) return err.message
  return 'Error inesperado del servidor'
}

/**
 * Valida datos contra un esquema Zod y retorna resultado estructurado.
 * @template T
 * @param {import('zod').ZodSchema<T>} schema
 * @param {unknown} data
 * @returns {Promise<{ success: true, data: T } | { success: false, error: string }>}
 */
export async function validate(schema, data) {
  const result = schema.safeParse(data)
  if (result.success) return { success: true, data: result.data }

  const messages = result.error.issues.map(
    issue => (issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message)
  )
  return {
    success: false,
    error: `Revisa los datos: ${messages.join('; ')}`,
  }
}
