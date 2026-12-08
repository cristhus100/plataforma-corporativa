import { z } from 'zod'
import {
  requiredString,
  optionalString,
  montoSchema,
  fechaColombiaSchema,
  emailSchema,
} from './common'

// Campos obligatorios: '' se trata como "falta" (mensaje "es requerido").
// En los demás, '' se convierte en null para poder vaciarlos al editar.
const REQUERIDOS = new Set(['cedula', 'primer_apellido', 'nombre'])

function normalizarVacios(datos) {
  if (!datos || typeof datos !== 'object') return datos
  const r = {}
  for (const [k, v] of Object.entries(datos)) {
    r[k] = v === '' ? (REQUERIDOS.has(k) ? undefined : null) : v
  }
  return r
}

/** Teléfono: se ignoran espacios, guiones y paréntesis; 7 a 10 dígitos. */
const telefono = z.preprocess(
  (v) => (typeof v === 'string' ? v.replace(/[\s()-]/g, '') : v),
  z.string().regex(/^\d{7,10}$/, 'Teléfono inválido (7 a 10 dígitos)').optional().nullable()
)

/** Texto libre opcional con límite razonable. */
const texto = (max = 200) => z.string().trim().max(max, `Máximo ${max} caracteres`).optional().nullable()

/** Minúsculas y espacios → guion bajo ("Union Libre" → "union_libre"). */
const aClave = (v) => (typeof v === 'string' ? v.trim().toLowerCase().replace(/\s+/g, '_') : v)

// Los valores aceptados son los que envían las pantallas de crear y editar
// trabajador (antes no coincidían y crear/editar fallaba con esos campos).
export const trabajadorSchema = z.preprocess(normalizarVacios, z.object({
  tipo_documento: z.enum(['CC', 'CE', 'TI', 'PA', 'NIT', 'Pasaporte']).optional().nullable(),
  cedula: requiredString('Cédula'),
  primer_apellido: requiredString('Primer apellido'),
  segundo_apellido: optionalString,
  nombre: requiredString('Nombre'),
  fecha_nacimiento: fechaColombiaSchema,
  lugar_nacimiento: optionalString,
  genero: z.enum(['M', 'F', 'O', 'Otro', 'masculino', 'femenino', 'otro']).optional().nullable(),
  estado_civil: z.preprocess(
    aClave,
    z.enum(['soltero', 'casado', 'union_libre', 'divorciado', 'viudo']).optional().nullable()
  ),
  rh: z
    .string()
    .regex(/^(A|B|AB|O)[+-]$/, 'RH inválido (ej: O+, A-)')
    .optional()
    .nullable(),
  telefono,
  email: emailSchema,
  direccion: texto(300),
  ciudad: optionalString,
  departamento: optionalString,
  departamento_residencia: optionalString,
  cargo_id: z.coerce.number().int().positive().optional().nullable(),
  departamento_id: z.coerce.number().int().positive().optional().nullable(),
  frente_trabajo_id: z.coerce.number().int().positive().optional().nullable(),
  fecha_ingreso: fechaColombiaSchema,
  tipo_contrato: z
    .enum(['indefinido', 'fijo', 'obra_labor', 'prestacion_servicios', 'aprendizaje'])
    .optional()
    .nullable(),
  salario: montoSchema,
  eps: optionalString,
  arl: optionalString,
  afp: optionalString,
  fondo_pension: optionalString,
  caja_compensacion: optionalString,
  banco: optionalString,
  tipo_cuenta: z.enum(['ahorros', 'corriente']).optional().nullable(),
  numero_cuenta: z.string().trim().max(30, 'Número de cuenta demasiado largo').optional().nullable(),
  nivel_educativo: optionalString,
  profesion: optionalString,
  observaciones: texto(2000),
  contacto_emergencia: optionalString,
  telefono_emergencia: telefono,
  contacto_emergencia_nombre: optionalString,
  contacto_emergencia_telefono: telefono,
  contacto_emergencia_parentesco: optionalString,
  activo: z.boolean().optional(),
  estado: z.enum(['activo', 'inactivo', 'vacaciones', 'incapacidad', 'retirado']).optional().nullable(),
}))
