'use server'

/**
 * Escrituras que antes hacían las pantallas directamente desde el navegador:
 * registros de documentos y fotos (el archivo se sube a Storage desde el
 * navegador; aquí se valida y se guarda el registro), mantenimientos,
 * operador asignado, edición de nómina y alertas descartadas.
 */

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { verificarAdmin, formatearError, validate } from './helpers'
import { hoyColombia } from '@/lib/utils/fecha'

const idNum = z.coerce.number().int().positive()
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida').optional().nullable()
const textoCorto = (max) => z.string().trim().max(max).optional().nullable()

// ─── DOCUMENTOS ──────────────────────────────────────────────

const ENTIDADES = {
  maquinaria: {
    tabla: 'documentos_maquinaria', fk: 'maquinaria_id', bucket: 'documentos-maquinaria',
    carpeta: (id) => `maquinaria/${id}/`, columnaRuta: 'ruta_archivo', ruta: (id) => `/maquinaria/${id}`,
  },
  trabajador: {
    tabla: 'documentos_trabajadores', fk: 'trabajador_id', bucket: 'documentos-trabajadores',
    carpeta: (id) => `${id}/`, columnaRuta: 'ruta_archivo', ruta: (id) => `/trabajadores/${id}`,
  },
  vehiculo: {
    tabla: 'documentos_vehiculos', fk: 'vehiculo_id', bucket: 'documentos-vehiculos',
    carpeta: (id) => `${id}/`, columnaRuta: 'archivo_url', ruta: (id) => `/vehiculos/${id}`,
  },
}

const documentoSchema = z.object({
  entidadId: idNum,
  tipo_documento_id: idNum,
  ruta: z.string().min(3).max(300),
  nombre_archivo: z.string().trim().min(1).max(255),
  tamano_bytes: z.coerce.number().int().nonnegative().max(100 * 1024 * 1024).optional().nullable(),
  tipo_mime: textoCorto(150),
  numero_documento: textoCorto(100),
  fecha_emision: fecha,
  fecha_vencimiento: fecha,
  observaciones: textoCorto(2000),
})

/** La ruta debe estar en la carpeta de la entidad y sin "..": no se puede apuntar a archivos ajenos. */
function rutaValida(ruta, carpeta) {
  return ruta.startsWith(carpeta) && !ruta.includes('..') && /^[A-Za-z0-9/_.-]+$/.test(ruta)
}

function vacioANull(obj) {
  const r = {}
  for (const [k, v] of Object.entries(obj || {})) r[k] = v === '' ? null : v
  return r
}

/**
 * Guarda el registro de un documento ya subido a Storage desde el navegador.
 * @param {'maquinaria'|'trabajador'|'vehiculo'} entidad
 */
export async function registrarDocumento(entidad, datos) {
  try {
    const cfg = ENTIDADES[entidad]
    if (!cfg) throw new Error('Tipo de documento inválido')
    const { supabase, user } = await verificarAdmin()

    const validacion = await validate(documentoSchema, vacioANull(datos))
    if (!validacion.success) throw new Error(validacion.error)
    const d = validacion.data
    if (!rutaValida(d.ruta, cfg.carpeta(d.entidadId))) throw new Error('Ruta de archivo inválida')
    if (d.fecha_emision && d.fecha_vencimiento && d.fecha_vencimiento < d.fecha_emision) {
      throw new Error('La fecha de vencimiento no puede ser anterior a la de emisión')
    }

    const comunes = {
      [cfg.fk]: d.entidadId,
      tipo_documento_id: d.tipo_documento_id,
      numero_documento: d.numero_documento || null,
      fecha_emision: d.fecha_emision || null,
      fecha_vencimiento: d.fecha_vencimiento || null,
      observaciones: d.observaciones || null,
    }
    let fila
    if (entidad === 'vehiculo') {
      fila = { ...comunes, archivo_url: d.ruta }
    } else {
      fila = {
        ...comunes,
        nombre_archivo: d.nombre_archivo,
        ruta_archivo: d.ruta,
        tamano_bytes: d.tamano_bytes ?? null,
        tipo_mime: d.tipo_mime || null,
      }
      if (entidad === 'maquinaria') fila.nombre = d.nombre_archivo
      if (entidad === 'trabajador') fila.created_by = user.id
    }

    const { error } = await supabase.from(cfg.tabla).insert([fila])
    if (error) throw error

    revalidatePath(cfg.ruta(d.entidadId))
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

/**
 * Elimina el registro del documento y luego su archivo en Storage
 * (en ese orden: si falla la base, el archivo no se pierde).
 */
export async function eliminarDocumento(entidad, documentoId) {
  try {
    const cfg = ENTIDADES[entidad]
    if (!cfg) throw new Error('Tipo de documento inválido')
    const { supabase } = await verificarAdmin()

    const id = z.union([z.string().uuid(), idNum]).safeParse(documentoId)
    if (!id.success) throw new Error('Documento inválido')

    const { data: doc, error: errDoc } = await supabase
      .from(cfg.tabla)
      .select(`id, ${cfg.fk}, ${cfg.columnaRuta}`)
      .eq('id', id.data)
      .maybeSingle()
    if (errDoc) throw errDoc
    if (!doc) throw new Error('El documento no existe')

    const { error } = await supabase.from(cfg.tabla).delete().eq('id', id.data)
    if (error) throw error

    const ruta = doc[cfg.columnaRuta]
    if (ruta) {
      const { error: errSt } = await supabase.storage.from(cfg.bucket).remove([ruta])
      if (errSt) console.error('[eliminarDocumento] archivo no borrado:', ruta, errSt.message)
    }

    revalidatePath(cfg.ruta(doc[cfg.fk]))
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

// ─── FOTOS DE MAQUINARIA ─────────────────────────────────────

const fotoSchema = z.object({
  maquinariaId: idNum,
  ruta: z.string().min(3).max(300),
  nombre_original: textoCorto(255),
  descripcion: textoCorto(500),
})

export async function registrarFotoMaquinaria(datos) {
  try {
    const { supabase } = await verificarAdmin()
    const validacion = await validate(fotoSchema, vacioANull(datos))
    if (!validacion.success) throw new Error(validacion.error)
    const d = validacion.data
    if (!rutaValida(d.ruta, `maquinaria/${d.maquinariaId}/`)) throw new Error('Ruta de archivo inválida')

    // La primera foto queda como principal (se decide aquí, no en el navegador)
    const { count, error: errCount } = await supabase
      .from('fotos_maquinaria')
      .select('id', { count: 'exact', head: true })
      .eq('maquinaria_id', d.maquinariaId)
    if (errCount) throw errCount

    const { error } = await supabase.from('fotos_maquinaria').insert([{
      maquinaria_id: d.maquinariaId,
      ruta_archivo: d.ruta,
      nombre_original: d.nombre_original || null,
      descripcion: d.descripcion || null,
      es_principal: (count || 0) === 0,
    }])
    if (error) throw error

    revalidatePath(`/maquinaria/${d.maquinariaId}`)
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

export async function eliminarFotoMaquinaria(fotoId) {
  try {
    const { supabase } = await verificarAdmin()
    const id = idNum.safeParse(fotoId)
    if (!id.success) throw new Error('Foto inválida')

    const { data: foto, error: errFoto } = await supabase
      .from('fotos_maquinaria')
      .select('id, maquinaria_id, ruta_archivo, es_principal')
      .eq('id', id.data)
      .maybeSingle()
    if (errFoto) throw errFoto
    if (!foto) throw new Error('La foto no existe')

    const { error } = await supabase.from('fotos_maquinaria').delete().eq('id', foto.id)
    if (error) throw error

    if (foto.ruta_archivo) {
      const { error: errSt } = await supabase.storage.from('fotos-maquinaria').remove([foto.ruta_archivo])
      if (errSt) console.error('[eliminarFotoMaquinaria] archivo no borrado:', errSt.message)
    }

    // Si era la principal, la más reciente pasa a serlo
    if (foto.es_principal) {
      const { data: siguiente } = await supabase
        .from('fotos_maquinaria')
        .select('id')
        .eq('maquinaria_id', foto.maquinaria_id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (siguiente) {
        await supabase.from('fotos_maquinaria').update({ es_principal: true }).eq('id', siguiente.id)
      }
    }

    revalidatePath(`/maquinaria/${foto.maquinaria_id}`)
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

export async function marcarFotoPrincipal(maquinariaId, fotoId) {
  try {
    const { supabase } = await verificarAdmin()
    const maq = idNum.safeParse(maquinariaId)
    const foto = idNum.safeParse(fotoId)
    if (!maq.success || !foto.success) throw new Error('Foto inválida')

    // Verificar que la foto sea de esa máquina antes de tocar nada
    const { data: existe, error: errExiste } = await supabase
      .from('fotos_maquinaria')
      .select('id')
      .eq('id', foto.data)
      .eq('maquinaria_id', maq.data)
      .maybeSingle()
    if (errExiste) throw errExiste
    if (!existe) throw new Error('La foto no pertenece a este equipo')

    const { error: e1 } = await supabase
      .from('fotos_maquinaria').update({ es_principal: false })
      .eq('maquinaria_id', maq.data).neq('id', foto.data)
    if (e1) throw e1
    const { error: e2 } = await supabase
      .from('fotos_maquinaria').update({ es_principal: true }).eq('id', foto.data)
    if (e2) throw e2

    revalidatePath(`/maquinaria/${maq.data}`)
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

// ─── MANTENIMIENTOS (historial preventivo / correctivo) ──────

const mantenimientoSchema = z.object({
  entidadId: idNum,
  tipo: z.enum(['preventivo', 'correctivo']),
  titulo: z.string().trim().min(1, 'El título es obligatorio').max(200),
  descripcion: textoCorto(2000),
  fecha,
  lectura: z.coerce.number().nonnegative('La lectura no puede ser negativa').max(10_000_000).optional().nullable(),
  operador_nombre: textoCorto(150),
  costo: z.coerce.number().nonnegative('El costo no puede ser negativo').max(1e12).optional().nullable(),
  proveedor: textoCorto(200),
})

/**
 * @param {'maquinaria'|'vehiculo'} entidad
 * `lectura` es el horómetro (maquinaria) o el kilometraje (vehículo).
 */
export async function registrarMantenimiento(entidad, datos) {
  try {
    if (entidad !== 'maquinaria' && entidad !== 'vehiculo') throw new Error('Tipo inválido')
    const { supabase } = await verificarAdmin()
    const validacion = await validate(mantenimientoSchema, vacioANull(datos))
    if (!validacion.success) throw new Error(validacion.error)
    const d = validacion.data

    const comunes = {
      tipo: d.tipo,
      titulo: d.titulo,
      descripcion: d.descripcion || null,
      fecha: d.fecha || hoyColombia(),
      operador_nombre: d.operador_nombre || null,
      costo: d.costo ?? null,
      proveedor: d.proveedor || null,
    }
    const { error } = entidad === 'maquinaria'
      ? await supabase.from('mantenimientos').insert([{ ...comunes, maquinaria_id: d.entidadId, horometro: d.lectura ?? null }])
      : await supabase.from('mantenimientos_vehiculos').insert([{
        ...comunes, vehiculo_id: d.entidadId, kilometraje: d.lectura ?? null, tipo_mantenimiento: d.tipo,
      }])
    if (error) throw error

    revalidatePath(entidad === 'maquinaria' ? `/maquinaria/${d.entidadId}` : `/vehiculos/${d.entidadId}`)
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

// ─── OPERADOR ASIGNADO ───────────────────────────────────────

/** Asigna (o quita, con trabajadorId = null) el operador de una máquina. */
export async function asignarOperadorMaquinaria(maquinariaId, trabajadorId) {
  try {
    const { supabase } = await verificarAdmin()
    const maq = idNum.safeParse(maquinariaId)
    if (!maq.success) throw new Error('Equipo inválido')

    let cambios = { operador_id: null, operador_asignado_desde: null }
    if (trabajadorId !== null && trabajadorId !== undefined && trabajadorId !== '') {
      const trab = idNum.safeParse(trabajadorId)
      if (!trab.success) throw new Error('Trabajador inválido')
      const { data: t, error: errT } = await supabase
        .from('trabajadores').select('id').eq('id', trab.data).eq('activo', true).maybeSingle()
      if (errT) throw errT
      if (!t) throw new Error('El trabajador no existe o está retirado')
      cambios = { operador_id: trab.data, operador_asignado_desde: hoyColombia() }
    }

    const { error } = await supabase.from('maquinaria').update(cambios).eq('id', maq.data)
    if (error) throw error

    revalidatePath(`/maquinaria/${maq.data}`)
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

// ─── NÓMINA (ajuste manual de conceptos) ─────────────────────

const monto = z.coerce.number().nonnegative('Los valores no pueden ser negativos').max(1e12)
const nominaEdicionSchema = z.object({
  sueldo_basico: monto.optional(),
  auxilio_transporte: monto.optional(),
  horas_extras_diurnas: monto.optional(),
  horas_extras_nocturnas: monto.optional(),
  horas_extras_dominicales: monto.optional(),
  horas_recargo_nocturno: monto.optional(),
  horas_recargo_dominical: monto.optional(),
  comisiones: monto.optional(),
  bonificaciones: monto.optional(),
  otros_devengos: monto.optional(),
  deduccion_salud: monto.optional(),
  deduccion_pension: monto.optional(),
  embargos: monto.optional(),
  libranzas: monto.optional(),
  otras_deducciones: monto.optional(),
}).strict()

/**
 * Ajusta los conceptos de una nómina. Solo si el período está abierto y la
 * nómina no se ha pagado.
 */
export async function actualizarNomina(nominaId, datos) {
  try {
    const { supabase } = await verificarAdmin()
    const id = idNum.safeParse(nominaId)
    if (!id.success) throw new Error('Nómina inválida')
    const validacion = await validate(nominaEdicionSchema, datos)
    if (!validacion.success) throw new Error(validacion.error)

    const { data: nomina, error: errN } = await supabase
      .from('nominas')
      .select('id, pagado, periodo_nomina_id, periodos_nomina(estado)')
      .eq('id', id.data)
      .maybeSingle()
    if (errN) throw errN
    if (!nomina) throw new Error('La nómina no existe')
    if (nomina.pagado) throw new Error('Esta nómina ya fue pagada y no se puede modificar')
    const estado = Array.isArray(nomina.periodos_nomina) ? nomina.periodos_nomina[0]?.estado : nomina.periodos_nomina?.estado
    if (estado && estado !== 'abierto') throw new Error('El período de nómina ya no está abierto')

    const { error } = await supabase.from('nominas').update(validacion.data).eq('id', id.data)
    if (error) throw error

    revalidatePath(`/nomina/${nomina.periodo_nomina_id}`)
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}

// ─── ALERTAS DESCARTADAS ─────────────────────────────────────

export async function descartarAlerta(entidadId) {
  try {
    const { supabase, user } = await verificarAdmin()
    const id = idNum.safeParse(entidadId)
    if (!id.success) throw new Error('Alerta inválida')
    const { error } = await supabase
      .from('alertas_suprimidas')
      .insert([{ entidad_id: id.data, suprimido_por: user.email || user.id }])
    if (error) throw error
    return { success: true }
  } catch (err) {
    return formatearError(err)
  }
}
