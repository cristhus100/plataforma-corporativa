-- =====================================================================
-- 21 · Quitar de public.trabajadores los datos personales
-- =====================================================================
-- Ya viven en public.trabajadores_privado (solo admin, ver 20). Se aplica
-- después de desplegar el código que lee y escribe allí. Con esto el rol
-- "usuario" deja de poder leerlos (antes cualquier sesión los veía).
-- Los UNIQUE de cédula y email se van con las columnas; existen en la tabla
-- privada.
ALTER TABLE public.trabajadores
  DROP COLUMN IF EXISTS cedula,
  DROP COLUMN IF EXISTS tipo_documento,
  DROP COLUMN IF EXISTS email,
  DROP COLUMN IF EXISTS telefono,
  DROP COLUMN IF EXISTS direccion,
  DROP COLUMN IF EXISTS ciudad,
  DROP COLUMN IF EXISTS departamento,
  DROP COLUMN IF EXISTS departamento_residencia,
  DROP COLUMN IF EXISTS barrio,
  DROP COLUMN IF EXISTS estado_civil,
  DROP COLUMN IF EXISTS nacionalidad,
  DROP COLUMN IF EXISTS genero,
  DROP COLUMN IF EXISTS lugar_nacimiento,
  DROP COLUMN IF EXISTS rh,
  DROP COLUMN IF EXISTS eps,
  DROP COLUMN IF EXISTS arl,
  DROP COLUMN IF EXISTS afp,
  DROP COLUMN IF EXISTS fondo_pension,
  DROP COLUMN IF EXISTS caja_compensacion,
  DROP COLUMN IF EXISTS tipo_contrato,
  DROP COLUMN IF EXISTS nivel_educativo,
  DROP COLUMN IF EXISTS profesion,
  DROP COLUMN IF EXISTS observaciones,
  DROP COLUMN IF EXISTS notas,
  DROP COLUMN IF EXISTS contacto_emergencia,
  DROP COLUMN IF EXISTS contacto_emergencia_nombre,
  DROP COLUMN IF EXISTS contacto_emergencia_telefono,
  DROP COLUMN IF EXISTS contacto_emergencia_parentesco,
  DROP COLUMN IF EXISTS telefono_emergencia,
  DROP COLUMN IF EXISTS parentesco_emergencia;
