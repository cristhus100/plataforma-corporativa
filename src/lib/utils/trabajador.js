// ============================================
// ESTADOS DE TRABAJADORES
// ============================================
export const ESTADOS_TRABAJADOR = {
  activo: { label: 'Activo', badge: 'border-green-200 bg-green-50 text-green-700', dot: 'bg-green-500' },
  inactivo: { label: 'Inactivo', badge: 'border-gray-200 bg-gray-100 text-gray-700', dot: 'bg-gray-400' },
  vacaciones: { label: 'Vacaciones', badge: 'border-blue-200 bg-blue-50 text-blue-700', dot: 'bg-blue-500' },
  incapacidad: { label: 'Incapacidad', badge: 'border-orange-200 bg-orange-50 text-orange-700', dot: 'bg-orange-500' },
  retirado: { label: 'Retirado', badge: 'border-red-200 bg-red-50 text-red-700', dot: 'bg-red-500' },
}

export const getEstadoTrabajador = (trabajador) => {
  if (!trabajador) return ESTADOS_TRABAJADOR.inactivo
  const activo = trabajador.activo
  const estado = trabajador.estado || (activo ? 'activo' : 'inactivo')
  return ESTADOS_TRABAJADOR[estado] || ESTADOS_TRABAJADOR.inactivo
}

/**
 * Utilidades para manejo de datos de trabajadores
 */

export function getNombreCompleto(trabajador) {
  if (!trabajador) return 'Sin nombre';

  if (trabajador.nombre || trabajador.primer_apellido) {
    const partes = [
      trabajador.nombre,
      trabajador.primer_apellido,
      trabajador.segundo_apellido,
    ].filter(Boolean);
    if (partes.length > 0) return partes.join(' ');
  }

  if (trabajador.nombres || trabajador.apellidos) {
    const partes = [trabajador.nombres, trabajador.apellidos].filter(Boolean);
    if (partes.length > 0) return partes.join(' ');
  }

  return 'Sin nombre';
}

export function getIniciales(trabajador) {
  if (!trabajador) return '?';

  const nombre = trabajador.nombre || trabajador.nombres || '';
  const apellido = trabajador.primer_apellido || trabajador.apellidos || '';

  const inicial1 = nombre.trim().charAt(0).toUpperCase();
  const inicial2 = apellido.trim().charAt(0).toUpperCase();

  const iniciales = `${inicial1}${inicial2}`.trim();
  return iniciales || '?';
}

export function getPrimerNombre(trabajador) {
  if (!trabajador) return '';
  if (trabajador.nombre) return trabajador.nombre.trim().split(' ')[0];
  if (trabajador.nombres) return trabajador.nombres.trim().split(' ')[0];
  return '';
}

export function getPrimerApellido(trabajador) {
  if (!trabajador) return '';
  if (trabajador.primer_apellido) return trabajador.primer_apellido.trim();
  if (trabajador.apellidos) return trabajador.apellidos.trim().split(' ')[0];
  return '';
}

/**
 * Extrae el salario de la relación embebida `trabajadores_salario`
 * (PostgREST la devuelve como objeto o como arreglo según la versión).
 * Devuelve null si no hay salario o el usuario no es admin (RLS).
 */
export function extraerSalario(relacion) {
  const fila = Array.isArray(relacion) ? relacion[0] : relacion;
  const valor = fila?.salario;
  return valor === null || valor === undefined ? null : Number(valor);
}

/**
 * Guarda el salario de un trabajador en la tabla solo-admin.
 * Un salario vacío o 0 no se guarda (el formulario convierte '' en 0).
 */
export async function guardarSalario(supabase, trabajadorId, salario) {
  const valor = Number(salario);
  if (!Number.isFinite(valor) || valor <= 0) return;
  const { error } = await supabase
    .from('trabajadores_salario')
    .upsert({ trabajador_id: Number(trabajadorId), salario: valor }, { onConflict: 'trabajador_id' });
  if (error) throw error;
}

/** Campos que viven en trabajadores_bancario (solo admin), no en trabajadores. */
export const CAMPOS_BANCARIOS = ['banco', 'tipo_cuenta', 'numero_cuenta'];

/**
 * Lee la relación trabajadores_bancario (objeto o arreglo de 1) devuelta por
 * Supabase. Para un usuario no admin la RLS devuelve vacío → campos null.
 */
export function extraerBancario(relacion) {
  const fila = Array.isArray(relacion) ? relacion[0] : relacion;
  return {
    banco: fila?.banco ?? null,
    tipo_cuenta: fila?.tipo_cuenta ?? null,
    numero_cuenta: fila?.numero_cuenta ?? null,
  };
}

/**
 * Guarda los datos bancarios en la tabla solo-admin. Solo toca los campos
 * presentes en `datos` (undefined = no enviado); null vacía el campo.
 */
export async function guardarDatosBancarios(supabase, trabajadorId, datos) {
  const fila = {};
  for (const k of CAMPOS_BANCARIOS) {
    if (datos?.[k] !== undefined) fila[k] = datos[k] === '' ? null : datos[k];
  }
  if (Object.keys(fila).length === 0) return;
  const { error } = await supabase
    .from('trabajadores_bancario')
    .upsert(
      { trabajador_id: Number(trabajadorId), ...fila, updated_at: new Date().toISOString() },
      { onConflict: 'trabajador_id' }
    );
  if (error) throw error;
}

export function getNombreCorto(trabajador) {
  const nombre = getPrimerNombre(trabajador);
  const apellido = getPrimerApellido(trabajador);
  return [nombre, apellido].filter(Boolean).join(' ') || 'Sin nombre';
}

// ─── Datos personales (tabla trabajadores_privado, solo admin) ───────────────

export const CAMPOS_PRIVADOS = [
  'cedula', 'tipo_documento', 'email', 'telefono', 'direccion', 'ciudad', 'departamento',
  'departamento_residencia', 'barrio', 'estado_civil', 'nacionalidad', 'genero', 'lugar_nacimiento',
  'rh', 'eps', 'arl', 'afp', 'fondo_pension', 'caja_compensacion', 'tipo_contrato', 'nivel_educativo',
  'profesion', 'observaciones', 'notas', 'contacto_emergencia', 'contacto_emergencia_nombre',
  'contacto_emergencia_telefono', 'contacto_emergencia_parentesco', 'telefono_emergencia',
  'parentesco_emergencia',
];

/** Fragmento de select para traer todos los datos personales embebidos. */
export const SELECT_PRIVADO = `trabajadores_privado(${CAMPOS_PRIVADOS.join(', ')})`;

/**
 * Pasa los datos de `trabajadores_privado` (objeto o arreglo de 1) al nivel
 * del trabajador. Para un usuario no admin la RLS devuelve null → campos null.
 */
export function aplanarPrivado(trabajador) {
  if (!trabajador || typeof trabajador !== 'object') return trabajador;
  const { trabajadores_privado: rel, ...resto } = trabajador;
  if (rel === undefined) return trabajador;
  const fila = (Array.isArray(rel) ? rel[0] : rel) || {};
  const out = { ...resto };
  for (const k of CAMPOS_PRIVADOS) out[k] = fila[k] ?? null;
  return out;
}

/** Cédula de un trabajador leído con `trabajadores_privado(cedula)` (o ya aplanado). */
export function cedulaDe(trabajador) {
  if (!trabajador) return null;
  const rel = trabajador.trabajadores_privado;
  const fila = Array.isArray(rel) ? rel[0] : rel;
  return fila?.cedula ?? trabajador.cedula ?? null;
}

/**
 * Guarda los datos personales en la tabla solo-admin. Solo toca los campos
 * presentes (undefined = no enviado); '' se guarda como null.
 */
export async function guardarDatosPrivados(supabase, trabajadorId, datos) {
  const fila = {};
  for (const k of CAMPOS_PRIVADOS) {
    if (datos?.[k] !== undefined) fila[k] = datos[k] === '' ? null : datos[k];
  }
  if (Object.keys(fila).length === 0) return;
  const { error } = await supabase
    .from('trabajadores_privado')
    .upsert(
      { trabajador_id: Number(trabajadorId), ...fila, updated_at: new Date().toISOString() },
      { onConflict: 'trabajador_id' }
    );
  if (error) throw error;
}

/** Separa los campos personales del resto de los datos de un trabajador. */
export function separarPrivados(datos) {
  const privados = {};
  const resto = {};
  for (const [k, v] of Object.entries(datos || {})) {
    if (CAMPOS_PRIVADOS.includes(k)) privados[k] = v;
    else resto[k] = v;
  }
  return { privados, resto };
}