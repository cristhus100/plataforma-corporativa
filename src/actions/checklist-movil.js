/**
 * SERVER ACTIONS — Formularios públicos por código QR (cabina).
 *
 * Operaciones sin sesión de usuario que escriben en BD usando el rol de
 * servicio (service role), que bypassa RLS. Por eso aquí:
 *   - se valida todo con Zod (campos exactos, rangos razonables),
 *   - los valores "de referencia" (horómetro/km inicial) se leen de la BD,
 *     nunca se confían al cliente,
 *   - solo se devuelven los campos que la pantalla necesita,
 *   - hay límite de envíos por IP,
 *   - los errores internos se registran en el servidor y al usuario se le
 *     muestra un mensaje genérico.
 */

'use server'

import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { z } from 'zod'
import { validate, verificarAdmin } from './helpers'
import { createServiceClient } from '@/lib/supabase/service'
import { CHECKLIST_ITEMS } from '@/lib/utils/checklist'
import { hoyColombia, validarFechaTurno } from '@/lib/utils/fecha'
import { limiteGlobal, ipDeCabeceras } from '@/lib/seguridad/rate-limit'

const ERROR_GENERICO = 'No se pudo guardar el registro. Intenta de nuevo o avisa al administrador.'
const ERROR_LIMITE = 'Demasiados envíos seguidos. Espera unos minutos e intenta de nuevo.'

// ─── Esquemas ────────────────────────────────────────────────

const idSchema = z.coerce.number().int().positive()
const estadoSchema = z.enum(['bien', 'regular', 'mal'])
const nombreOperador = z.string().trim()
  .min(2, 'Ingresa el nombre del operador (mínimo 2 caracteres)')
  .max(100, 'Nombre demasiado largo')
const cedulaOperador = z.string().trim().max(20, 'Cédula demasiado larga').optional().nullable()
const turnoSchema = z.enum(['A', 'B', 'C'])
const galonesSchema = z.number().positive('Ingresa una cantidad válida de galones').max(2000, 'Cantidad de galones no válida')

// Esquema de los 15 ítems del checklist (exactamente las claves de la tabla)
const itemsSchema = z.object(
  Object.fromEntries(CHECKLIST_ITEMS.map((i) => [i.key, estadoSchema]))
)

const checklistSchema = z.object({
  maquinariaId: idSchema,
  operador_nombre: nombreOperador,
  items: itemsSchema,
  observaciones: z.string().trim().max(500).optional().nullable(),
})

const tanqueoSchema = z.object({
  maquinariaId: idSchema,
  operador_nombre: nombreOperador,
  operador_cedula: cedulaOperador,
  turno: turnoSchema.optional(),
  galones: galonesSchema,
})

const horometroSchema = z.object({
  maquinariaId: idSchema,
  operador_nombre: nombreOperador,
  operador_cedula: cedulaOperador,
  turno: turnoSchema,
  fecha: z.string(),
  horometro_final: z.number().positive('Ingresa el horómetro final').max(10_000_000),
  tanqueo_galones: galonesSchema.optional().nullable(),
  condicion_filtro_aire: z.enum(['buena', 'regular', 'critica']).optional().nullable(),
})

const kilometrajeSchema = z.object({
  vehiculoId: idSchema,
  operador_nombre: nombreOperador,
  operador_cedula: cedulaOperador,
  turno: turnoSchema,
  fecha: z.string(),
  kilometraje_final: z.number().positive('Ingresa el kilometraje final').max(100_000_000),
  tanqueo_galones: galonesSchema.optional().nullable(),
})

const TIPOS_MANTENIMIENTO = ['aceite', 'filtro_combustible', 'filtro_aire']

const mantenimientoSchema = z.object({
  maquinariaId: idSchema,
  tecnico_nombre: z.string().trim()
    .min(2, 'Ingresa el nombre del técnico (mínimo 2 caracteres)')
    .max(100, 'Nombre demasiado largo'),
  tipos: z.array(z.enum(TIPOS_MANTENIMIENTO))
    .min(1, 'Selecciona qué se cambió')
    .max(TIPOS_MANTENIMIENTO.length),
  horometro: z.number().positive('Ingresa el horómetro').max(10_000_000),
})

// Diferencias máximas por registro (evita errores de digitación)
const MAX_HORAS_POR_REGISTRO = 1000
const MAX_KM_POR_REGISTRO = 5000

// ─── Helpers ─────────────────────────────────────────────────

async function limitePorIp(accion, max = 20, ventanaMs = 10 * 60_000) {
  // Contador global (base de datos), compartido por todas las instancias
  return limiteGlobal(`qr:${accion}:${ipDeCabeceras(await headers())}`, max, ventanaMs)
}

const ERROR_CARGA = 'No se pudo cargar el equipo. Revisa la conexión e intenta de nuevo.'

function fallo(contexto, err, mensaje = ERROR_GENERICO) {
  console.error(`[qr-cabina] ${contexto}:`, err)
  return { success: false, error: mensaje }
}

async function leerIntervalos(supabase) {
  const { data } = await supabase
    .from('configuracion_alertas')
    .select('intervalo_cambio_aceite, intervalo_cambio_filtros')
    .limit(1)
    .maybeSingle()
  return {
    aceite: data?.intervalo_cambio_aceite || 300,
    filtros: data?.intervalo_cambio_filtros || 120,
  }
}

// ─── Maquinaria ──────────────────────────────────────────────

/**
 * Carga los datos de la máquina para las páginas QR (checklist y horómetro).
 * Solo devuelve los campos que se muestran en cabina.
 */
export async function obtenerMaquinariaMovil(maquinariaId) {
  try {
    const id = idSchema.safeParse(maquinariaId)
    if (!id.success) return { success: false, error: 'Código QR inválido' }

    if (await limitePorIp('leer', 120)) return { success: false, error: ERROR_LIMITE }

    const supabase = createServiceClient()

    const { data, error } = await supabase
      .from('maquinaria')
      .select([
        'id', 'nombre', 'codigo_interno', 'horometro_actual', 'estado', 'ultima_condicion_filtro_aire',
        'ultimo_cambio_aceite_horometro', 'ultimo_cambio_aceite_fecha',
        'ultimo_cambio_filtro_combustible_horometro', 'ultimo_cambio_filtro_combustible_fecha',
        'ultimo_cambio_filtro_aire_horometro', 'ultimo_cambio_filtro_aire_fecha',
      ].join(', '))
      .eq('id', id.data)
      .eq('activo', true) // un equipo dado de baja no acepta registros por QR
      .maybeSingle()

    if (error) return fallo('obtenerMaquinariaMovil', error, ERROR_CARGA)
    if (!data) return { success: false, error: 'Equipo no encontrado' }

    const [{ data: checklistHoy }, intervalos] = await Promise.all([
      supabase
        .from('checklist_diario_maquinaria')
        .select('operador_nombre, total_fallas, fecha')
        .eq('maquinaria_id', id.data)
        .eq('fecha', hoyColombia())
        .limit(1)
        .maybeSingle(),
      leerIntervalos(supabase),
    ])

    return {
      success: true,
      maquinaria: { ...data, checklist_hoy: checklistHoy ?? null },
      intervalos,
    }
  } catch (err) {
    return fallo('obtenerMaquinariaMovil', err, ERROR_CARGA)
  }
}

/**
 * Guarda un checklist diario desde la página móvil por QR.
 */
export async function guardarChecklistMovil(datos) {
  try {
    if (await limitePorIp('checklist')) return { success: false, error: ERROR_LIMITE }

    const validacion = await validate(checklistSchema, datos)
    if (!validacion.success) return { success: false, error: validacion.error }

    return await aplicarChecklist(createServiceClient(), validacion.data)
  } catch (err) {
    return fallo('guardarChecklistMovil', err)
  }
}

/**
 * Lo mismo, desde el panel de administración (pestaña Checklist diario).
 * Usa la sesión del admin (RLS) en vez de la service role.
 */
export async function guardarChecklistAdmin(datos) {
  try {
    const { supabase } = await verificarAdmin()
    const validacion = await validate(checklistSchema, datos)
    if (!validacion.success) return { success: false, error: validacion.error }
    return await aplicarChecklist(supabase, validacion.data)
  } catch (err) {
    return fallo('guardarChecklistAdmin', err, err instanceof Error ? err.message : ERROR_GENERICO)
  }
}

// Núcleo compartido: checklist del día + último checklist en la máquina
async function aplicarChecklist(supabase, { maquinariaId, operador_nombre, items, observaciones }) {
    const hoy = hoyColombia()

    const { data: maquina } = await supabase
      .from('maquinaria')
      .select('horometro_actual')
      .eq('id', maquinariaId)
      .eq('activo', true) // un equipo dado de baja no acepta registros por QR
      .maybeSingle()

    if (!maquina) return { success: false, error: 'Equipo no encontrado' }

    const { error } = await supabase.from('checklist_diario_maquinaria').insert([{
      maquinaria_id: maquinariaId,
      operador_nombre,
      fecha: hoy,
      horometro: maquina.horometro_actual ?? null,
      ...items,
      total_fallas: Object.values(items).filter((v) => v === 'mal').length,
      observaciones: observaciones || null,
    }])

    // 23505 = violación de UNIQUE (maquinaria_id, fecha): ya hay checklist hoy
    if (error?.code === '23505') {
      return {
        success: false,
        error: 'Ya existe un checklist registrado para este equipo hoy.',
        duplicado: true,
      }
    }
    if (error) return fallo('guardarChecklistMovil', error)

    const { error: errMaq } = await supabase
      .from('maquinaria')
      .update({ ultimo_checklist_diario: hoy })
      .eq('id', maquinariaId)

    if (errMaq) return fallo('guardarChecklistMovil (maquinaria)', errMaq)

    revalidatePath(`/maquinaria/${maquinariaId}`)
    revalidatePath('/maquinaria')

    return { success: true }
}

/**
 * Registra un tanqueo desde la página móvil por QR (guarda en registros_horometro).
 */
export async function guardarTanqueoMovil(datos) {
  try {
    if (await limitePorIp('tanqueo')) return { success: false, error: ERROR_LIMITE }

    const validacion = await validate(tanqueoSchema, datos)
    if (!validacion.success) return { success: false, error: validacion.error }

    const { maquinariaId, operador_nombre, operador_cedula, turno, galones } = validacion.data
    const supabase = createServiceClient()

    const { data: maquina } = await supabase
      .from('maquinaria')
      .select('horometro_actual')
      .eq('id', maquinariaId)
      .eq('activo', true) // un equipo dado de baja no acepta registros por QR
      .maybeSingle()

    if (!maquina) return { success: false, error: 'Equipo no encontrado' }

    const horometro = maquina.horometro_actual ?? 0

    const { error } = await supabase.from('registros_horometro').insert([{
      maquinaria_id: maquinariaId,
      operador_nombre,
      operador_cedula: operador_cedula || '',
      turno: turno || 'A',
      fecha: hoyColombia(),
      horometro_inicial: horometro,
      horometro_final: horometro,
      tanqueo_galones: galones,
    }])

    if (error) return fallo('guardarTanqueoMovil', error)

    revalidatePath(`/maquinaria/${maquinariaId}`)
    revalidatePath('/maquinaria')

    return { success: true, galones, horometro }
  } catch (err) {
    return fallo('guardarTanqueoMovil', err)
  }
}

/**
 * Registra la lectura de horómetro de un turno (QR de cambio de aceite).
 * El horómetro inicial se toma de la BD, no del formulario.
 */
export async function guardarHorometroMovil(datos) {
  try {
    if (await limitePorIp('horometro')) return { success: false, error: ERROR_LIMITE }

    const validacion = await validate(horometroSchema, datos)
    if (!validacion.success) return { success: false, error: validacion.error }

    const d = validacion.data
    const errorFecha = validarFechaTurno(d.fecha)
    if (errorFecha) return { success: false, error: errorFecha }

    const supabase = createServiceClient()

    const { data: maquina } = await supabase
      .from('maquinaria')
      .select('horometro_actual')
      .eq('id', d.maquinariaId)
      .eq('activo', true) // un equipo dado de baja no acepta registros por QR
      .maybeSingle()

    if (!maquina) return { success: false, error: 'Equipo no encontrado' }

    const inicial = Number(maquina.horometro_actual) || 0
    if (d.horometro_final <= inicial) {
      return { success: false, error: `El horómetro final debe ser mayor al actual (${inicial} hrs)` }
    }
    if (d.horometro_final - inicial > MAX_HORAS_POR_REGISTRO) {
      return { success: false, error: `Revisa el horómetro final: son más de ${MAX_HORAS_POR_REGISTRO} horas desde la última lectura` }
    }

    const { error: errInsert } = await supabase.from('registros_horometro').insert([{
      maquinaria_id: d.maquinariaId,
      operador_nombre: d.operador_nombre,
      operador_cedula: d.operador_cedula || '',
      turno: d.turno,
      fecha: d.fecha,
      horometro_inicial: inicial,
      horometro_final: d.horometro_final,
      tanqueo_galones: d.tanqueo_galones ?? null,
      condicion_filtro_aire: d.condicion_filtro_aire || null,
    }])

    if (errInsert) return fallo('guardarHorometroMovil', errInsert)

    const cambios = { horometro_actual: d.horometro_final }
    if (d.condicion_filtro_aire) cambios.ultima_condicion_filtro_aire = d.condicion_filtro_aire

    const { error: errUpdate } = await supabase
      .from('maquinaria')
      .update(cambios)
      .eq('id', d.maquinariaId)

    if (errUpdate) return fallo('guardarHorometroMovil (maquinaria)', errUpdate)

    revalidatePath(`/maquinaria/${d.maquinariaId}`)
    revalidatePath('/maquinaria')

    return { success: true, horometro_inicial: inicial, horometro_final: d.horometro_final }
  } catch (err) {
    return fallo('guardarHorometroMovil', err)
  }
}

/**
 * Registra cambio de aceite y/o filtros desde el QR de mantenimiento.
 * Por cada tipo crea una fila en registros_horometro (historial) y actualiza
 * los campos "último cambio" de la máquina. El horómetro puede ser el actual
 * o una lectura mayor (si el técnico lo leyó después del último turno).
 */
export async function registrarMantenimientoMovil(datos) {
  try {
    if (await limitePorIp('mantenimiento', 10)) return { success: false, error: ERROR_LIMITE }

    const validacion = await validate(mantenimientoSchema, datos)
    if (!validacion.success) return { success: false, error: validacion.error }

    return await aplicarMantenimiento(createServiceClient(), validacion.data)
  } catch (err) {
    return fallo('registrarMantenimientoMovil', err)
  }
}

/**
 * Lo mismo, desde el panel de administración (pestaña Aceite y filtros).
 * Usa la sesión del admin (RLS) en vez de la service role.
 */
export async function registrarMantenimientoAdmin(datos) {
  try {
    const { supabase } = await verificarAdmin()
    const validacion = await validate(mantenimientoSchema, datos)
    if (!validacion.success) return { success: false, error: validacion.error }
    return await aplicarMantenimiento(supabase, validacion.data)
  } catch (err) {
    return fallo('registrarMantenimientoAdmin', err, err instanceof Error ? err.message : ERROR_GENERICO)
  }
}

// Núcleo compartido: historial en registros_horometro + "último cambio" en la máquina
async function aplicarMantenimiento(supabase, d) {
    const tipos = [...new Set(d.tipos)]

    const { data: maquina } = await supabase
      .from('maquinaria')
      .select('horometro_actual')
      .eq('id', d.maquinariaId)
      .eq('activo', true) // un equipo dado de baja no acepta registros por QR
      .maybeSingle()

    if (!maquina) return { success: false, error: 'Equipo no encontrado' }

    const actual = Number(maquina.horometro_actual) || 0
    if (d.horometro < actual) {
      return { success: false, error: `El horómetro no puede ser menor al actual (${actual} hrs)` }
    }
    if (d.horometro - actual > MAX_HORAS_POR_REGISTRO) {
      return { success: false, error: `Revisa el horómetro: son más de ${MAX_HORAS_POR_REGISTRO} horas sobre el actual` }
    }

    const hoy = hoyColombia()
    const filas = tipos.map((tipo) => ({
      maquinaria_id: d.maquinariaId,
      operador_nombre: d.tecnico_nombre,
      operador_cedula: '',
      fecha: hoy,
      horometro_inicial: d.horometro,
      horometro_final: d.horometro,
      es_cambio_aceite: tipo === 'aceite',
      es_cambio_filtro_combustible: tipo === 'filtro_combustible',
      es_cambio_filtro_aire: tipo === 'filtro_aire',
    }))

    const { error: errInsert } = await supabase.from('registros_horometro').insert(filas)
    if (errInsert) return fallo('registrarMantenimientoMovil', errInsert)

    const cambios = {}
    if (d.horometro > actual) cambios.horometro_actual = d.horometro
    if (tipos.includes('aceite')) {
      cambios.ultimo_cambio_aceite_horometro = d.horometro
      cambios.ultimo_cambio_aceite_fecha = hoy
      cambios.ultimo_cambio_aceite_operador = d.tecnico_nombre
    }
    if (tipos.includes('filtro_combustible')) {
      cambios.ultimo_cambio_filtro_combustible_horometro = d.horometro
      cambios.ultimo_cambio_filtro_combustible_fecha = hoy
      cambios.ultimo_cambio_filtro_combustible_operador = d.tecnico_nombre
    }
    if (tipos.includes('filtro_aire')) {
      cambios.ultimo_cambio_filtro_aire_horometro = d.horometro
      cambios.ultimo_cambio_filtro_aire_fecha = hoy
      cambios.ultimo_cambio_filtro_aire_operador = d.tecnico_nombre
      cambios.ultima_condicion_filtro_aire = 'buena'
    }

    const { error: errUpdate } = await supabase
      .from('maquinaria')
      .update(cambios)
      .eq('id', d.maquinariaId)

    if (errUpdate) return fallo('registrarMantenimientoMovil (maquinaria)', errUpdate)

    revalidatePath(`/maquinaria/${d.maquinariaId}`)
    revalidatePath('/maquinaria')

    return { success: true, tipos, horometro: d.horometro, fecha: hoy }
}

// ─── Vehículos ───────────────────────────────────────────────

/**
 * Carga los datos del vehículo para la página QR de kilometraje.
 */
export async function obtenerVehiculoMovil(vehiculoId) {
  try {
    const id = idSchema.safeParse(vehiculoId)
    if (!id.success) return { success: false, error: 'Código QR inválido' }

    if (await limitePorIp('leer', 120)) return { success: false, error: ERROR_LIMITE }

    const supabase = createServiceClient()
    const { data, error } = await supabase
      .from('vehiculos')
      .select('id, nombre, placa, kilometraje_actual')
      .eq('id', id.data)
      .eq('activo', true) // un equipo dado de baja no acepta registros por QR
      .maybeSingle()

    if (error) return fallo('obtenerVehiculoMovil', error, ERROR_CARGA)
    if (!data) return { success: false, error: 'Vehículo no encontrado' }

    return { success: true, vehiculo: data }
  } catch (err) {
    return fallo('obtenerVehiculoMovil', err, ERROR_CARGA)
  }
}

/**
 * Registra la lectura de kilometraje de un turno (QR de vehículo).
 * El kilometraje inicial se toma de la BD, no del formulario.
 */
export async function guardarKilometrajeMovil(datos) {
  try {
    if (await limitePorIp('kilometraje')) return { success: false, error: ERROR_LIMITE }

    const validacion = await validate(kilometrajeSchema, datos)
    if (!validacion.success) return { success: false, error: validacion.error }

    const d = validacion.data
    const errorFecha = validarFechaTurno(d.fecha)
    if (errorFecha) return { success: false, error: errorFecha }

    const supabase = createServiceClient()

    const { data: vehiculo } = await supabase
      .from('vehiculos')
      .select('kilometraje_actual')
      .eq('id', d.vehiculoId)
      .eq('activo', true) // un equipo dado de baja no acepta registros por QR
      .maybeSingle()

    if (!vehiculo) return { success: false, error: 'Vehículo no encontrado' }

    const inicial = Number(vehiculo.kilometraje_actual) || 0
    if (d.kilometraje_final <= inicial) {
      return { success: false, error: `El kilometraje final debe ser mayor al actual (${inicial} km)` }
    }
    if (d.kilometraje_final - inicial > MAX_KM_POR_REGISTRO) {
      return { success: false, error: `Revisa el kilometraje final: son más de ${MAX_KM_POR_REGISTRO} km desde la última lectura` }
    }

    const { error: errInsert } = await supabase.from('registros_vehiculos').insert([{
      vehiculo_id: d.vehiculoId,
      operador_nombre: d.operador_nombre,
      operador_cedula: d.operador_cedula || null,
      turno: d.turno,
      fecha: d.fecha,
      kilometraje_inicial: inicial,
      kilometraje_final: d.kilometraje_final,
      tanqueo_galones: d.tanqueo_galones ?? null,
    }])

    if (errInsert) return fallo('guardarKilometrajeMovil', errInsert)

    const { error: errUpdate } = await supabase
      .from('vehiculos')
      .update({ kilometraje_actual: d.kilometraje_final })
      .eq('id', d.vehiculoId)

    if (errUpdate) return fallo('guardarKilometrajeMovil (vehiculo)', errUpdate)

    revalidatePath(`/vehiculos/${d.vehiculoId}`)
    revalidatePath('/vehiculos')

    return { success: true, kilometraje_inicial: inicial, kilometraje_final: d.kilometraje_final }
  } catch (err) {
    return fallo('guardarKilometrajeMovil', err)
  }
}
