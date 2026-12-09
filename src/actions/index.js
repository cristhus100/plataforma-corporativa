/**
 * SERVER ACTIONS — Operaciones de escritura centralizadas
 *
 * Todas las mutaciones de datos se ejecutan desde el servidor,
 * validando autenticación y rol de administrador.
 */

'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { verificarAdmin, formatearError, validate } from './helpers'
import { z } from 'zod'
import { hoyColombia } from '@/lib/utils/fecha'
import { trabajadorSchema } from '@/lib/validaciones/trabajador'
import { guardarSalario, guardarDatosBancarios, guardarDatosPrivados, separarPrivados } from '@/lib/utils/trabajador'
import { ocultarDatosSensibles } from '@/lib/utils/historial'
import { maquinariaSchema } from '@/lib/validaciones/maquinaria'
import { vehiculoSchema } from '@/lib/validaciones/vehiculo'
import { anuncioSchema } from '@/lib/validaciones/anuncio'
import { frenteSchema } from '@/lib/validaciones/frente'
import { asignacionTurnoSchema, asistenciaTurnoSchema, asistenciaMasivaSchema } from '@/lib/validaciones/turnos'
import { ordenMantenimientoSchema, cambioEstadoOrdenSchema } from '@/lib/validaciones/orden_mantenimiento'

// ─── TRABAJADORES ────────────────────────────────────────────

/**
 * Crear un nuevo trabajador
 */
export async function crearTrabajador(formData) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(trabajadorSchema, formData)
    if (!validacion.success) throw new Error(validacion.error)
    // Salario, datos bancarios y datos personales viven en tablas solo admin
    const { salario, banco, tipo_cuenta, numero_cuenta, ...todo } = validacion.data
    const { privados, resto } = separarPrivados(todo)
    privados.tipo_documento = privados.tipo_documento || 'CC'

    // La cédula es única: se avisa antes de crear nada
    const { data: existente } = await supabase
      .from('trabajadores_privado').select('trabajador_id').eq('cedula', privados.cedula).maybeSingle()
    if (existente) throw new Error('Ya existe un trabajador con esa cédula')

    const { data, error } = await supabase
      .from('trabajadores')
      .insert([{ ...resto, activo: true }])
      .select('id')
      .single()

    if (error) throw error

    try {
      await guardarDatosPrivados(supabase, data.id, privados)
    } catch (errPriv) {
      // Sin datos personales el registro queda incompleto: se deshace
      await supabase.from('trabajadores').delete().eq('id', data.id)
      throw errPriv
    }
    await guardarSalario(supabase, data.id, salario)
    await guardarDatosBancarios(supabase, data.id, { banco, tipo_cuenta, numero_cuenta })

    revalidatePath('/trabajadores')
    return { success: true, id: data.id }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Actualizar un trabajador existente
 */
export async function actualizarTrabajador(id, formData, opciones = {}) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(trabajadorSchema, formData)
    if (!validacion.success) throw new Error(validacion.error)
    const { salario, banco, tipo_cuenta, numero_cuenta, ...todo } = validacion.data
    // undefined = no enviado (no se toca); null = vaciar el campo
    Object.keys(todo).forEach(k => { if (todo[k] === undefined) delete todo[k] })
    const { privados, resto: datos } = separarPrivados(todo)

    if (Object.keys(datos).length > 0) {
      const { error } = await supabase
        .from('trabajadores')
        .update(datos)
        .eq('id', id)
      if (error) throw error
    }

    await guardarDatosPrivados(supabase, id, privados)
    await guardarSalario(supabase, id, salario)
    await guardarDatosBancarios(supabase, id, { banco, tipo_cuenta, numero_cuenta })

    // Historial de cambios (solo admin): igual no guarda salario ni banco
    const descripcion = typeof opciones.descripcionHistorial === 'string'
      ? ocultarDatosSensibles(opciones.descripcionHistorial).trim().slice(0, 2000)
      : ''
    if (descripcion) {
      const { error: errHist } = await supabase.from('historial_trabajadores').insert({
        trabajador_id: Number(id),
        tipo_evento: 'actualizacion',
        descripcion,
        fecha_evento: new Date().toISOString(),
      })
      if (errHist) console.error('[actualizarTrabajador] historial:', errHist)
    }

    revalidatePath(`/trabajadores/${id}`)
    revalidatePath('/trabajadores')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Eliminar (soft-delete) un trabajador
 */
export async function eliminarTrabajador(id) {
  try {
    const { supabase } = await verificarAdmin()
    const { error } = await supabase
      .from('trabajadores')
      .update({ activo: false, estado: 'retirado' })
      .eq('id', id)
    if (error) throw error

    revalidatePath('/trabajadores')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

// ─── MAQUINARIA ───────────────────────────────────────────────

/**
 * Subir foto al storage de Supabase (server-side)
 */
async function subirFotoStorage(supabase, bucket, fileName, base64Data) {
  const buffer = Buffer.from(base64Data, 'base64')
  const { error } = await supabase.storage
    .from(bucket)
    .upload(fileName, buffer, {
      cacheControl: '3600',
      upsert: true,
      contentType: 'image/jpeg',
    })
  if (error) throw error

  const { data: { publicUrl } } = supabase.storage.from(bucket).getPublicUrl(fileName)
  return publicUrl
}

/**
 * Crear nueva maquinaria
 */
export async function crearMaquinaria(formData) {
  try {
    const { supabase } = await verificarAdmin()

    // Validar datos (limpiando campos temporales _foto*)
    const dataToValidate = { ...formData }
    delete dataToValidate._fotoBase64
    delete dataToValidate._fotoNombre
    const validacion = await validate(maquinariaSchema, dataToValidate)
    if (!validacion.success) throw new Error(validacion.error)
    let datosValidados = validacion.data

    let fotoUrl = null
    if (formData._fotoBase64 && formData._fotoNombre) {
      const ext = formData._fotoNombre.split('.').pop()
      const fileName = `${datosValidados.codigo_interno || 'maq'}-${Date.now()}.${ext}`
      fotoUrl = await subirFotoStorage(supabase, 'fotos-maquinaria', fileName, formData._fotoBase64)
    }

    const dataToInsert = {
      ...datosValidados,
      estado: datosValidados.estado || 'operativa',
      foto_url: fotoUrl,
      activo: true,
    }

    const { data, error } = await supabase
      .from('maquinaria')
      .insert([dataToInsert])
      .select()

    if (error) throw error

    revalidatePath('/maquinaria')
    return { success: true, id: data?.[0]?.id }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Actualizar maquinaria existente
 */
export async function actualizarMaquinaria(id, formData) {
  try {
    const { supabase } = await verificarAdmin()

    const dataToValidate = { ...formData }
    delete dataToValidate._fotoBase64
    delete dataToValidate._fotoNombre
    const validacion = await validate(maquinariaSchema, dataToValidate)
    if (!validacion.success) throw new Error(validacion.error)
    const datos = { ...validacion.data }
    // '' → null para poder vaciar campos opcionales (antes se ignoraban)
    Object.keys(datos).forEach(k => { if (datos[k] === '') datos[k] = null })

    const { error } = await supabase
      .from('maquinaria')
      .update(datos)
      .eq('id', id)

    if (error) throw error

    revalidatePath(`/maquinaria/${id}`)
    revalidatePath('/maquinaria')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Eliminar (soft-delete) maquinaria
 */
export async function eliminarMaquinaria(id) {
  try {
    const { supabase } = await verificarAdmin()
    const { error } = await supabase
      .from('maquinaria')
      .update({ activo: false, estado: 'dada_de_baja' })
      .eq('id', id)
    if (error) throw error

    revalidatePath('/maquinaria')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

// ─── VEHÍCULOS ────────────────────────────────────────────────

/**
 * Crear nuevo vehículo
 */
export async function crearVehiculo(formData) {
  try {
    const { supabase } = await verificarAdmin()

    // Validar datos (limpiando campos temporales _foto*)
    const dataToValidate = { ...formData }
    delete dataToValidate._fotoBase64
    delete dataToValidate._fotoNombre
    const validacion = await validate(vehiculoSchema, dataToValidate)
    if (!validacion.success) throw new Error(validacion.error)
    let datosValidados = validacion.data

    let fotoUrl = null
    if (formData._fotoBase64 && formData._fotoNombre) {
      const ext = formData._fotoNombre.split('.').pop()
      const fileName = `${datosValidados.placa || 'veh'}-${Date.now()}.${ext}`
      fotoUrl = await subirFotoStorage(supabase, 'fotos-maquinaria', fileName, formData._fotoBase64)
    }

    const payload = {
      ...datosValidados,
      placa: (datosValidados.placa || '').toUpperCase(),
      estado: datosValidados.estado || 'operativo',
      foto_url: fotoUrl,
      activo: true,
    }

    const { data, error } = await supabase
      .from('vehiculos')
      .insert([payload])
      .select()

    if (error) throw error

    revalidatePath('/vehiculos')
    return { success: true, id: data?.[0]?.id }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Actualizar vehículo existente
 */
export async function actualizarVehiculo(id, formData) {
  try {
    const { supabase } = await verificarAdmin()

    const dataToValidate = { ...formData }
    delete dataToValidate._fotoBase64
    delete dataToValidate._fotoNombre
    const validacion = await validate(vehiculoSchema, dataToValidate)
    if (!validacion.success) throw new Error(validacion.error)
    const datos = { ...validacion.data }
    // '' → null para poder vaciar campos opcionales (antes se ignoraban)
    Object.keys(datos).forEach(k => { if (datos[k] === '') datos[k] = null })

    const { error } = await supabase
      .from('vehiculos')
      .update(datos)
      .eq('id', id)

    if (error) throw error

    revalidatePath(`/vehiculos/${id}`)
    revalidatePath('/vehiculos')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Eliminar (soft-delete) vehículo
 */
export async function eliminarVehiculo(id) {
  try {
    const { supabase } = await verificarAdmin()
    const { error } = await supabase
      .from('vehiculos')
      .update({ activo: false, estado: 'fuera_servicio' })
      .eq('id', id)
    if (error) throw error

    revalidatePath('/vehiculos')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

const mantenimientoVehiculoSchema = z.object({
  vehiculoId: z.coerce.number().int().positive(),
  tecnico_nombre: z.string().trim()
    .min(2, 'Ingresa el nombre del técnico (mínimo 2 caracteres)')
    .max(100, 'Nombre demasiado largo'),
  tipo: z.enum(['aceite', 'filtro_combustible']),
})

/**
 * Registra cambio de aceite o de filtro de combustible de un vehículo:
 * historial (registros_vehiculos) + "último cambio" en el vehículo, con el
 * kilometraje actual leído en el servidor y la fecha de Colombia.
 */
export async function registrarMantenimientoVehiculo(datos) {
  try {
    const { supabase } = await verificarAdmin()
    const validacion = await validate(mantenimientoVehiculoSchema, datos)
    if (!validacion.success) throw new Error(validacion.error)
    const d = validacion.data

    const { data: vehiculo, error: errVeh } = await supabase
      .from('vehiculos')
      .select('kilometraje_actual')
      .eq('id', d.vehiculoId)
      .eq('activo', true)
      .maybeSingle()
    if (errVeh) throw errVeh
    if (!vehiculo) throw new Error('Vehículo no encontrado')

    const km = Number(vehiculo.kilometraje_actual) || 0
    const hoy = hoyColombia()

    const { error: errInsert } = await supabase.from('registros_vehiculos').insert([{
      vehiculo_id: d.vehiculoId,
      operador_nombre: d.tecnico_nombre,
      fecha: hoy,
      kilometraje_inicial: km,
      kilometraje_final: km,
      es_cambio_aceite: d.tipo === 'aceite',
      es_cambio_filtro_combustible: d.tipo === 'filtro_combustible',
    }])
    if (errInsert) throw errInsert

    const prefijo = d.tipo === 'aceite' ? 'ultimo_cambio_aceite' : 'ultimo_cambio_filtro_combustible'
    const { error: errUpdate } = await supabase.from('vehiculos').update({
      [`${prefijo}_horometro`]: km,
      [`${prefijo}_fecha`]: hoy,
      [`${prefijo}_operador`]: d.tecnico_nombre,
    }).eq('id', d.vehiculoId)
    if (errUpdate) throw errUpdate

    revalidatePath(`/vehiculos/${d.vehiculoId}`)
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

// ─── ANUNCIOS / COMUNICADOS ───────────────────────────────────

/**
 * Crear nuevo anuncio
 */
export async function crearAnuncio(formData) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(anuncioSchema, formData)
    if (!validacion.success) throw new Error(validacion.error)
    const datos = validacion.data

    const { error } = await supabase
      .from('comunicados')
      .insert([{
        titulo: datos.titulo,
        contenido: datos.contenido,
        tipo: datos.tipo || 'general',
        prioridad: datos.prioridad || 'media',
        fecha_publicacion: new Date().toISOString(),
        activo: true,
      }])

    if (error) throw error

    revalidatePath('/anuncios')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Actualizar anuncio existente
 */
export async function actualizarAnuncio(id, formData) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(anuncioSchema, formData)
    if (!validacion.success) throw new Error(validacion.error)
    const datos = validacion.data

    const { error } = await supabase
      .from('comunicados')
      .update({
        titulo: datos.titulo,
        contenido: datos.contenido,
        tipo: datos.tipo,
        prioridad: datos.prioridad,
      })
      .eq('id', id)

    if (error) throw error

    revalidatePath('/anuncios')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Eliminar (soft-delete) anuncio
 */
export async function eliminarAnuncio(id) {
  try {
    const { supabase } = await verificarAdmin()
    const { error } = await supabase
      .from('comunicados')
      .update({ activo: false })
      .eq('id', id)
    if (error) throw error

    revalidatePath('/anuncios')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

// ─── CONFIGURACIÓN ─────────────────────────────────────────────

/**
 * Guardar configuración de alertas
 */
export async function guardarConfiguracionAlertas(config) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(
      z.object({
        email_notifications: z.boolean().optional(),
        email_destino: z.string().email().optional().nullable(),
        alertar_vencidos: z.boolean().optional(),
        alertar_criticos: z.boolean().optional(),
        alertar_proximos: z.boolean().optional(),
        dias_anticipacion: z.coerce.number().int().nonnegative().optional(),
      }),
      config
    )
    if (!validacion.success) throw new Error(validacion.error)

    const { error } = await supabase
      .from('configuracion_alertas')
      .upsert({
        id: 1,
        email_notifications: config.email_notifications ?? true,
        email_destino: config.email_destino || null,
        alertar_vencidos: config.alertar_vencidos ?? true,
        alertar_criticos: config.alertar_criticos ?? true,
        alertar_proximos: config.alertar_proximos ?? true,
        dias_anticipacion: config.dias_anticipacion ?? 30,
      })

    if (error) throw error

    revalidatePath('/configuracion')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

// ─── TURNOS ────────────────────────────────────────────────────

/**
 * Crear asignaciones de turno
 */
export async function crearAsignacionesTurno(asignaciones) {
  try {
    const { supabase } = await verificarAdmin()

    // Validar cada asignación individual
    for (const a of asignaciones) {
      const v = await validate(asignacionTurnoSchema, a)
      if (!v.success) throw new Error(v.error)
    }

    const data = asignaciones.map(a => ({
      trabajador_id: Number(a.trabajador_id),
      tipo_turno_id: Number(a.tipo_turno_id),
      frente_trabajo_id: a.frente_trabajo_id ? Number(a.frente_trabajo_id) : null,
      fecha_inicio: a.fecha_inicio,
      fecha_fin: a.fecha_fin || null,
      estado: 'activo',
      observaciones: a.observaciones || null,
    }))

    const { data: result, error } = await supabase
      .from('asignaciones_turno')
      .insert(data)
      .select()

    if (error) throw error

    revalidatePath('/turnos')
    return { success: true, data: result || [] }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Actualizar una asignación de turno
 */
export async function actualizarAsignacionTurno(id, cambios) {
  try {
    const { supabase } = await verificarAdmin()

    const idAsignacion = Number(id)
    if (!Number.isInteger(idAsignacion) || idAsignacion <= 0) {
      throw new Error('Asignación inválida')
    }

    const validacion = await validate(asignacionTurnoSchema.partial(), cambios)
    if (!validacion.success) throw new Error(validacion.error)

    const { data: result, error } = await supabase
      .from('asignaciones_turno')
      .update(validacion.data)
      .eq('id', idAsignacion)
      .select()
      .single()

    if (error) throw error

    revalidatePath('/turnos')
    return { success: true, data: result }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Eliminar (soft-delete) una asignación de turno
 */
export async function eliminarAsignacionTurno(id) {
  try {
    const { supabase } = await verificarAdmin()

    const { error } = await supabase
      .from('asignaciones_turno')
      .update({ activo: false, estado: 'inactivo' })
      .eq('id', id)

    if (error) throw error

    revalidatePath('/turnos')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

// ─── ASISTENCIA TURNOS ─────────────────────────────────────────

/**
 * Registrar asistencia de un trabajador
 */
export async function registrarAsistenciaTurno(fecha, trabajadorId, tipoTurnoId, estado) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(asistenciaTurnoSchema, {
      fecha,
      trabajador_id: trabajadorId,
      tipo_turno_id: tipoTurnoId,
      estado,
    })
    if (!validacion.success) throw new Error(validacion.error)

    const { error } = await supabase
      .from('registro_asistencia_turno')
      .upsert({
        fecha,
        trabajador_id: Number(trabajadorId),
        tipo_turno_id: Number(tipoTurnoId),
        estado,
      }, {
        onConflict: 'fecha,trabajador_id,tipo_turno_id',
      })

    if (error) throw error

    revalidatePath('/turnos/asistencia')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Registrar asistencia masiva
 */
export async function registrarAsistenciaMasiva(registros) {
  try {
    const { supabase } = await verificarAdmin()

    // Validar cada registro
    for (const r of registros) {
      const v = await validate(asistenciaTurnoSchema, r)
      if (!v.success) throw new Error(v.error)
    }

    const { error } = await supabase
      .from('registro_asistencia_turno')
      .upsert(
        registros.map(r => ({
          fecha: r.fecha,
          trabajador_id: Number(r.trabajador_id),
          tipo_turno_id: Number(r.tipo_turno_id),
          estado: r.estado,
        })),
        { onConflict: 'fecha,trabajador_id,tipo_turno_id' }
      )

    if (error) throw error

    revalidatePath('/turnos/asistencia')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

// ─── AUDITORÍAS ───────────────────────────────────────────────

/**
 * Registrar resultado de auditoría (checklist diario)
 */
export async function guardarChecklistAuditoria(frenteId, respuestas) {
  try {
    const { supabase } = await verificarAdmin()

    console.log('Checklist guardado (pendiente implementación DB):', { frenteId, respuestas })

    revalidatePath('/auditorias')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

// ─── FRENTES DE TRABAJO ────────────────────────────────────────

/**
 * Crear un frente de trabajo
 */
export async function crearFrente(formData) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(frenteSchema, formData)
    if (!validacion.success) throw new Error(validacion.error)
    const datos = validacion.data

    const { data, error } = await supabase
      .from('frentes_trabajo')
      .insert([{
        codigo: datos.codigo.toUpperCase(),
        nombre: datos.nombre,
        ubicacion: datos.ubicacion || null,
        ciudad: datos.ciudad || null,
        departamento: datos.departamento || null,
        activo: true,
      }])
      .select()
      .single()

    if (error) throw error

    revalidatePath('/configuracion')
    return { success: true, id: data.id }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Actualizar un frente de trabajo
 */
export async function actualizarFrente(id, formData) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(frenteSchema, formData)
    if (!validacion.success) throw new Error(validacion.error)
    const datos = {
      codigo: validacion.data.codigo?.toUpperCase(),
      nombre: validacion.data.nombre,
      ubicacion: validacion.data.ubicacion || null,
      ciudad: validacion.data.ciudad || null,
      departamento: validacion.data.departamento || null,
      activo: formData.activo !== undefined ? formData.activo : true,
    }
    Object.keys(datos).forEach(k => { if (datos[k] === '' || datos[k] === undefined) datos[k] = null })

    const { error } = await supabase
      .from('frentes_trabajo')
      .update(datos)
      .eq('id', id)

    if (error) throw error

    revalidatePath('/configuracion')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Eliminar (soft-delete) un frente de trabajo
 */
export async function eliminarFrente(id) {
  try {
    const { supabase } = await verificarAdmin()

    const { error } = await supabase
      .from('frentes_trabajo')
      .update({ activo: false })
      .eq('id', id)

    if (error) throw error

    revalidatePath('/configuracion')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

// ─── TIPOS DE MAQUINARIA ──────────────────────────────────────

/**
 * Crear un tipo de maquinaria
 */
export async function crearTipoMaquinaria(formData) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(
      z.object({ nombre: z.string().min(1, 'Nombre es requerido').trim(), descripcion: z.string().optional().nullable() }),
      formData
    )
    if (!validacion.success) throw new Error(validacion.error)
    const datos = validacion.data

    const { data, error } = await supabase
      .from('tipos_maquinaria')
      .insert([{
        nombre: datos.nombre,
        descripcion: datos.descripcion || null,
      }])
      .select()
      .single()

    if (error) throw error

    revalidatePath('/configuracion')
    return { success: true, id: data.id }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Actualizar un tipo de maquinaria
 */
export async function actualizarTipoMaquinaria(id, formData) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(
      z.object({ nombre: z.string().min(1).trim().optional(), descripcion: z.string().optional().nullable() }),
      formData
    )
    if (!validacion.success) throw new Error(validacion.error)
    const datos = validacion.data

    const { error } = await supabase
      .from('tipos_maquinaria')
      .update(datos)
      .eq('id', id)

    if (error) throw error

    revalidatePath('/configuracion')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Eliminar un tipo de maquinaria
 */
export async function eliminarTipoMaquinaria(id) {
  try {
    const { supabase } = await verificarAdmin()

    const { error } = await supabase
      .from('tipos_maquinaria')
      .delete()
      .eq('id', id)

    if (error) throw error

    revalidatePath('/configuracion')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

// ─── CONFIGURACIÓN DE UMBRALES ─────────────────────────────────

/**
 * Guardar configuración de umbrales de mantenimiento
 */
export async function configurarUmbrales(umbrales) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(
      z.object({
        email_notifications: z.boolean().optional(),
        email_destino: z.string().email().optional().nullable(),
        alertar_vencidos: z.boolean().optional(),
        alertar_criticos: z.boolean().optional(),
        alertar_proximos: z.boolean().optional(),
        dias_anticipacion: z.coerce.number().int().nonnegative().optional(),
        horometro_maximo: z.coerce.number().nonnegative().optional().nullable(),
        intervalo_cambio_aceite: z.coerce.number().nonnegative().optional(),
        intervalo_cambio_filtros: z.coerce.number().nonnegative().optional(),
      }),
      umbrales
    )
    if (!validacion.success) throw new Error(validacion.error)

    const { error } = await supabase
      .from('configuracion_alertas')
      .upsert({
        id: 1,
        email_notifications: umbrales.email_notifications ?? true,
        email_destino: umbrales.email_destino || null,
        alertar_vencidos: umbrales.alertar_vencidos ?? true,
        alertar_criticos: umbrales.alertar_criticos ?? true,
        alertar_proximos: umbrales.alertar_proximos ?? true,
        dias_anticipacion: umbrales.dias_anticipacion ?? 30,
        horometro_maximo: umbrales.horometro_maximo ?? null,
        intervalo_cambio_aceite: umbrales.intervalo_cambio_aceite ?? 300,
        intervalo_cambio_filtros: umbrales.intervalo_cambio_filtros ?? 120,
      })

    if (error) throw error

    revalidatePath('/configuracion')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

// ─── ÓRDENES DE MANTENIMIENTO ─────────────────────────────────

/**
 * Crear una nueva orden de mantenimiento
 */
export async function crearOrdenMantenimiento(formData) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(ordenMantenimientoSchema, formData)
    if (!validacion.success) throw new Error(validacion.error)

    const datos = {
      titulo: validacion.data.titulo,
      descripcion: validacion.data.descripcion || null,
      tipo: validacion.data.tipo || 'preventivo',
      prioridad: validacion.data.prioridad || 'media',
      estado: 'pendiente',
      maquinaria_id: validacion.data.maquinaria_id ? Number(validacion.data.maquinaria_id) : null,
      vehiculo_id: validacion.data.vehiculo_id ? Number(validacion.data.vehiculo_id) : null,
      frente_trabajo_id: validacion.data.frente_trabajo_id ? Number(validacion.data.frente_trabajo_id) : null,
      responsable_id: validacion.data.responsable_id ? Number(validacion.data.responsable_id) : null,
      fecha_programada: validacion.data.fecha_programada,
      fecha_inicio: validacion.data.fecha_inicio || null,
      horometro_actual: validacion.data.horometro_actual != null ? Number(validacion.data.horometro_actual) : null,
      costo_estimado: validacion.data.costo_estimado != null ? Number(validacion.data.costo_estimado) : null,
      observaciones: validacion.data.observaciones || null,
      activo: true,
    }

    const { data, error } = await supabase
      .from('ordenes_mantenimiento')
      .insert([datos])
      .select()
      .single()

    if (error) throw error

    revalidatePath('/mantenimiento/ordenes')
    return { success: true, id: data.id }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Actualizar una orden de mantenimiento
 */
export async function actualizarOrdenMantenimiento(id, formData) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(ordenMantenimientoSchema, formData)
    if (!validacion.success) throw new Error(validacion.error)

    const datos = {
      titulo: validacion.data.titulo,
      descripcion: validacion.data.descripcion || null,
      tipo: validacion.data.tipo || 'preventivo',
      prioridad: validacion.data.prioridad || 'media',
      maquinaria_id: validacion.data.maquinaria_id ? Number(validacion.data.maquinaria_id) : null,
      vehiculo_id: validacion.data.vehiculo_id ? Number(validacion.data.vehiculo_id) : null,
      frente_trabajo_id: validacion.data.frente_trabajo_id ? Number(validacion.data.frente_trabajo_id) : null,
      responsable_id: validacion.data.responsable_id ? Number(validacion.data.responsable_id) : null,
      fecha_programada: validacion.data.fecha_programada,
      horometro_actual: validacion.data.horometro_actual != null ? Number(validacion.data.horometro_actual) : null,
      costo_estimado: validacion.data.costo_estimado != null ? Number(validacion.data.costo_estimado) : null,
      observaciones: validacion.data.observaciones || null,
    }

    // Limpiar vacíos
    Object.keys(datos).forEach(k => { if (datos[k] === '' || datos[k] === undefined) delete datos[k] })

    const { error } = await supabase
      .from('ordenes_mantenimiento')
      .update(datos)
      .eq('id', id)

    if (error) throw error

    revalidatePath(`/mantenimiento/ordenes/${id}`)
    revalidatePath('/mantenimiento/ordenes')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Eliminar (soft-delete) una orden de mantenimiento
 */
export async function eliminarOrdenMantenimiento(id) {
  try {
    const { supabase } = await verificarAdmin()

    const { error } = await supabase
      .from('ordenes_mantenimiento')
      .update({ activo: false })
      .eq('id', id)

    if (error) throw error

    revalidatePath('/mantenimiento/ordenes')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Cambiar el estado de una orden de mantenimiento
 * (pendiente → en_proceso → completado, o cancelado)
 */
export async function cambiarEstadoOrdenMantenimiento(id, nuevoEstado) {
  try {
    const { supabase } = await verificarAdmin()

    const validacion = await validate(cambioEstadoOrdenSchema, { estado: nuevoEstado })
    if (!validacion.success) throw new Error(validacion.error)

    const updateData = { estado: validacion.data.estado }

    // Si se completa, registrar fecha de finalización
    if (nuevoEstado === 'completado') {
      updateData.fecha_fin = new Date().toISOString().split('T')[0]
    }

    const { error } = await supabase
      .from('ordenes_mantenimiento')
      .update(updateData)
      .eq('id', id)

    if (error) throw error

    revalidatePath(`/mantenimiento/ordenes/${id}`)
    revalidatePath('/mantenimiento/ordenes')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

// ─── ROLES DE USUARIO ─────────────────────────────────────────

/**
 * Cambiar el rol de un usuario
 */
export async function actualizarRolUsuario(userId, nuevoRol) {
  try {
    const { supabase, user } = await verificarAdmin()

    const idPerfil = Number(userId)
    if (!Number.isInteger(idPerfil) || idPerfil <= 0) {
      throw new Error('Usuario inválido')
    }

    const { data: perfilObjetivo, error: errorPerfil } = await supabase
      .from('perfiles')
      .select('user_id')
      .eq('id', idPerfil)
      .single()

    if (errorPerfil || !perfilObjetivo) throw new Error('Usuario no encontrado')

    if (perfilObjetivo.user_id === user.id) {
      throw new Error('No puedes cambiar tu propio rol')
    }

    const validacion = await validate(
      z.enum(['admin', 'usuario']),
      nuevoRol
    )
    if (!validacion.success) throw new Error(validacion.error)

    const { error } = await supabase
      .from('perfiles')
      .update({ rol: validacion.data })
      .eq('id', idPerfil)

    if (error) throw error

    revalidatePath('/configuracion')
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}
