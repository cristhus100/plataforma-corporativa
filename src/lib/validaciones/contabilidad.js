import { z } from 'zod'
import { requiredString, optionalString, montoSchema, requiredId } from './common'

export const cuentaSchema = z.object({
  codigo: requiredString('Código de cuenta'),
  nombre: requiredString('Nombre de cuenta'),
  tipo: z.enum(['activo', 'pasivo', 'patrimonio', 'ingreso', 'gasto', 'costo']),
  naturaleza: z.enum(['debito', 'credito']),
  nivel: z.coerce.number().int().min(1).max(9),
  codigo_padre: optionalString,
  activa: z.boolean().optional(),
  acepta_movimiento: z.boolean().optional(),
  descripcion: optionalString,
  pide_tercero: z.boolean().optional(),
  pide_centro_costo: z.boolean().optional(),
})

export const asientoContableSchema = z.object({
  cuenta_id: requiredId('Cuenta contable'),
  // '' (sin tercero en el formulario) se trata como null, no como 0
  tercero_id: z.preprocess(
    (v) => (v === '' || v === undefined ? null : v),
    z.coerce.number().int().positive().nullable()
  ),
  // Opcional: si viene vacía se usa el concepto del comprobante
  descripcion: z.string().max(500).optional().nullable(),
  naturaleza: z.enum(['debito', 'credito']),
  valor: z.coerce.number().positive('El valor del asiento debe ser mayor a cero'),
})

export const lineasComprobanteSchema = z
  .array(asientoContableSchema)
  .min(2, 'El comprobante debe tener al menos dos líneas')
  .max(500, 'Demasiadas líneas (máximo 500)')

export const comprobanteSchema = z.object({
  tipo_comprobante_id: requiredId('Tipo de comprobante'),
  fecha: z.string().optional(),
  concepto: requiredString('Concepto'),
  origen: z.string().optional(),
  lineas: z.string().min(1, 'Debe haber al menos una línea'),
})
