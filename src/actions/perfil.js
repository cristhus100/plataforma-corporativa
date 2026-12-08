'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { errorDeRpc } from '@/lib/servidor/rpc'

/**
 * Cambia el nombre visible del usuario que tiene la sesión.
 * Usa la función `actualizar_mi_nombre` (migración 15), que solo puede
 * tocar nombre_mostrar de la propia fila: el rol no se puede cambiar así.
 */
export async function actualizarMiNombre(nombre) {
  try {
    const texto = typeof nombre === 'string' ? nombre.trim() : ''
    if (texto.length < 2 || texto.length > 80) {
      return { error: 'El nombre debe tener entre 2 y 80 caracteres' }
    }

    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Tu sesión expiró. Vuelve a iniciar sesión.' }

    const { data, error } = await supabase.rpc('actualizar_mi_nombre', { p_nombre: texto })
    if (error) throw errorDeRpc(error, 'actualizarMiNombre')

    revalidatePath('/', 'layout')
    return { success: true, nombre: data }
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'No se pudo guardar el nombre' }
  }
}
