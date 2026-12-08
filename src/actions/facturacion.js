'use server'

import { revalidatePath } from 'next/cache'
import { verificarAdmin, formatearError, validate } from './helpers'
import { errorDeRpc, leerJsonValidado } from '@/lib/servidor/rpc'
import {
  terceroSchema, facturaSchema, itemsFacturaSchema, reciboCajaSchema,
  notaCreditoSchema, notaDebitoSchema,
} from '@/lib/validaciones/facturacion'

/**
 * Crear un nuevo tercero (cliente/proveedor)
 */
export async function crearTercero(formData) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(terceroSchema, formData)
    if (!validacion.success) throw new Error(validacion.error)
    const datos = validacion.data

    const { data, error } = await supabase
      .from('terceros')
      .insert([{
        tipo_documento: datos.tipo_documento || 'NIT',
        numero_documento: datos.numero_documento,
        digito_verificacion: datos.digito_verificacion ?? null,
        nombre_completo: datos.nombre_completo,
        nombre_comercial: datos.nombre_comercial || null,
        direccion: datos.direccion || null,
        ciudad: datos.ciudad || null,
        departamento: datos.departamento || null,
        telefono: datos.telefono || null,
        email: datos.email || null,
        regimen_iva: datos.regimen_iva || 'comun',
        regimen_tributario: datos.regimen_tributario || 'ordinario',
        autorretenedor: datos.autorretenedor === true,
        tipo_tercero: datos.tipo_tercero || 'cliente',
        plazo_credito_dias: datos.plazo_credito_dias ?? 30,
        cupo_credito: datos.cupo_credito ?? 0,
        notas: datos.notas || null,
        activo: true,
      }])
      .select()
      .single()

    if (error) throw error

    revalidatePath('/facturacion/terceros')
    return { success: true, id: data.id }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Actualizar un tercero existente
 */
export async function actualizarTercero(id, formData) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(terceroSchema, formData)
    if (!validacion.success) throw new Error(validacion.error)
    const datos = { ...validacion.data }
    Object.keys(datos).forEach(k => { if (datos[k] === '' || datos[k] === null) delete datos[k] })

    const { error } = await supabase
      .from('terceros')
      .update(datos)
      .eq('id', id)

    if (error) throw error

    revalidatePath(`/facturacion/terceros/${id}`)
    revalidatePath('/facturacion/terceros')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Eliminar (soft-delete) un tercero
 */
export async function eliminarTercero(id) {
  try {
    const { supabase } = await verificarAdmin()
    const { error } = await supabase
      .from('terceros')
      .update({ activo: false })
      .eq('id', id)
    if (error) throw error

    revalidatePath('/facturacion/terceros')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Crear una nueva factura.
 *
 * Todo ocurre en la función `crear_factura` de la base de datos (una sola
 * transacción): reserva el consecutivo sin repetirlo, calcula subtotal,
 * descuento, IVA y total en el servidor e inserta factura + ítems.
 */
export async function crearFactura(formData) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(facturaSchema, formData)
    if (!validacion.success) throw new Error(validacion.error)
    const datos = validacion.data

    const items = leerJsonValidado(datos.items, itemsFacturaSchema, 'ítems')

    const { data, error } = await supabase.rpc('crear_factura', {
      p_factura: {
        tipo_documento_id: Number(datos.tipo_documento_id),
        tercero_id: Number(datos.tercero_id),
        fecha_emision: datos.fecha_emision || null,
        fecha_vencimiento: datos.fecha_vencimiento || null,
        notas: datos.notas || null,
        orden_servicio: datos.orden_servicio || null,
      },
      p_items: items,
    })
    if (error) throw errorDeRpc(error, 'crearFactura')

    revalidatePath('/facturacion/facturas')
    return { success: true, id: data.id, numero: data.numero }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Editar una factura pendiente (sin pagos ni notas). Cliente, fechas,
 * notas e ítems se guardan en una transacción (`actualizar_factura`);
 * el tipo de documento y el número no cambian.
 */
export async function actualizarFactura(id, entrada) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(facturaSchema, entrada)
    if (!validacion.success) throw new Error(validacion.error)
    const datos = validacion.data

    const items = leerJsonValidado(datos.items, itemsFacturaSchema, 'ítems')

    const { data, error } = await supabase.rpc('actualizar_factura', {
      p_factura_id: Number(id),
      p_factura: {
        tercero_id: Number(datos.tercero_id),
        fecha_emision: datos.fecha_emision || null,
        fecha_vencimiento: datos.fecha_vencimiento || null,
        notas: datos.notas || null,
        orden_servicio: datos.orden_servicio || null,
      },
      p_items: items,
    })
    if (error) throw errorDeRpc(error, 'actualizarFactura')

    revalidatePath(`/facturacion/facturas/${id}`)
    revalidatePath('/facturacion/facturas')
    return { success: true, total: data.total }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Anular una factura (solo si no tiene pagos registrados)
 */
export async function anularFactura(id, motivo) {
  try {
    const { supabase } = await verificarAdmin()

    const { count, error: errPagos } = await supabase
      .from('recibos_caja')
      .select('id', { count: 'exact', head: true })
      .eq('factura_id', id)
      .eq('activo', true)
    if (errPagos) throw errPagos
    if (count > 0) {
      throw new Error('La factura tiene pagos registrados. Use una nota crédito en lugar de anularla.')
    }

    const { error } = await supabase
      .from('facturas')
      .update({ estado: 'anulada', notas: motivo || 'Anulada por el usuario' })
      .eq('id', id)
      .neq('estado', 'anulada')

    if (error) throw error

    revalidatePath(`/facturacion/facturas/${id}`)
    revalidatePath('/facturacion/facturas')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Registrar un pago/abono a una factura.
 * La función `registrar_pago_factura` bloquea la factura, valida contra el
 * saldo real (total + ND − NC − pagos previos), numera el recibo (RC-000001)
 * y recalcula el estado (parcial / pagada).
 */
export async function registrarPago(formData) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(reciboCajaSchema, formData)
    if (!validacion.success) throw new Error(validacion.error)
    const datos = validacion.data

    const { data, error } = await supabase.rpc('registrar_pago_factura', {
      p: {
        factura_id: Number(datos.factura_id),
        valor_pagado: datos.valor_pagado,
        valor_aplicado: datos.valor_aplicado || null,
        fecha_pago: datos.fecha_pago || null,
        forma_pago: datos.forma_pago || 'transferencia',
        numero_comprobante_transaccion: datos.numero_comprobante_transaccion || null,
        banco_origen: datos.banco_origen || null,
        notas: datos.notas || null,
      },
    })
    if (error) throw errorDeRpc(error, 'registrarPago')

    revalidatePath(`/facturacion/facturas/${datos.factura_id}`)
    revalidatePath('/facturacion/facturas')
    revalidatePath('/facturacion/cartera')
    revalidatePath('/facturacion/recibos')
    return { success: true, numero_recibo: data.numero_recibo, estado: data.estado, saldo: data.saldo }
  } catch (err) {
    return formatearError(err)
  }
}

async function crearNota(clase, schema, entrada) {
  const { supabase } = await verificarAdmin()

  const validacion = await validate(schema, entrada)
  if (!validacion.success) throw new Error(validacion.error)
  const d = validacion.data

  const { data, error } = await supabase.rpc('crear_nota_factura', {
    p_clase: clase,
    p: {
      factura_id: Number(d.factura_id),
      tipo_documento_id: Number(d.tipo_documento_id),
      motivo: d.motivo,
      subtotal: d.subtotal ?? null,
      iva: d.iva ?? 0,
      total: d.total ?? null,
    },
  })
  if (error) throw errorDeRpc(error, `crearNota:${clase}`)

  revalidatePath(`/facturacion/facturas/${d.factura_id}`)
  revalidatePath(clase === 'credito' ? '/facturacion/notas-credito' : '/facturacion/notas-debito')
  revalidatePath('/facturacion/cartera')
  return { success: true, id: data.id, numero: data.numero }
}

/**
 * Crear nota crédito (no puede superar lo facturado)
 */
export async function crearNotaCredito(data) {
  try {
    return await crearNota('credito', notaCreditoSchema, data)
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Crear nota débito
 */
export async function crearNotaDebito(data) {
  try {
    return await crearNota('debito', notaDebitoSchema, data)
  } catch (err) {
    return formatearError(err)
  }
}
