'use server'

import { revalidatePath } from 'next/cache'
import { verificarAdmin, formatearError, validate } from './helpers'
import { errorDeRpc, leerJsonValidado } from '@/lib/servidor/rpc'
import { comprobanteSchema, cuentaSchema, lineasComprobanteSchema } from '@/lib/validaciones/contabilidad'

/**
 * Crear un comprobante contable con sus asientos.
 *
 * La función `crear_comprobante` de la base de datos hace todo en una
 * transacción: valida cuentas (activas, que acepten movimiento, tercero si
 * lo exigen), exige débitos = créditos y numera por tipo (CD-0001, EG-0001…).
 */
export async function crearComprobante(entrada) {
  try {
    const { supabase } = await verificarAdmin()

    // La pantalla envía FormData; también se acepta un objeto plano
    const objeto = entrada instanceof FormData ? Object.fromEntries(entrada.entries()) : entrada

    const validacion = await validate(comprobanteSchema, objeto)
    if (!validacion.success) throw new Error(validacion.error)
    const datos = validacion.data

    const lineas = leerJsonValidado(datos.lineas, lineasComprobanteSchema, 'líneas')

    const { data, error } = await supabase.rpc('crear_comprobante', {
      p: {
        tipo_comprobante_id: Number(datos.tipo_comprobante_id),
        fecha: datos.fecha || null,
        concepto: datos.concepto,
        origen: datos.origen || 'manual',
      },
      p_lineas: lineas,
    })
    if (error) throw errorDeRpc(error, 'crearComprobante')

    revalidatePath('/contabilidad/comprobantes')
    return { success: true, id: data.id, numero: data.numero }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Anular un comprobante contable
 */
export async function anularComprobante(id, motivo) {
  try {
    const { supabase } = await verificarAdmin()
    const { error } = await supabase
      .from('comprobantes')
      .update({
        estado: 'anulado',
        motivo_anulacion: motivo || 'Anulado por el usuario',
        fecha_anulacion: new Date().toISOString(),
      })
      .eq('id', id)

    if (error) throw error

    revalidatePath(`/contabilidad/comprobante/${id}`)
    revalidatePath('/contabilidad/comprobantes')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Crear una cuenta en el PUC
 */
export async function crearCuenta(formData) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(cuentaSchema, formData)
    if (!validacion.success) throw new Error(validacion.error)
    const d = validacion.data

    const datos = {
      codigo: d.codigo,
      nombre: d.nombre,
      tipo: d.tipo,
      naturaleza: d.naturaleza,
      nivel: d.nivel,
      codigo_padre: d.codigo_padre || null,
      activa: d.activa !== false,
      acepta_movimiento: d.acepta_movimiento !== false,
      descripcion: d.descripcion || null,
      pide_tercero: d.pide_tercero === true,
      pide_centro_costo: d.pide_centro_costo === true,
    }

    const { data, error } = await supabase
      .from('plan_cuentas')
      .insert([datos])
      .select()
      .single()

    if (error) throw error

    revalidatePath('/contabilidad/puc')
    return { success: true, id: data.id }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Actualizar una cuenta del PUC
 */
export async function actualizarCuenta(id, formData) {
  try {
    const { supabase } = await verificarAdmin()

    const datos = { ...formData }
    Object.keys(datos).forEach(k => { if (datos[k] === '') datos[k] = null })

    const { error } = await supabase
      .from('plan_cuentas')
      .update(datos)
      .eq('id', id)

    if (error) throw error

    revalidatePath('/contabilidad/puc')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}
