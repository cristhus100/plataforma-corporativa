-- =====================================================================
-- 20 · Datos personales de trabajadores: solo admin
-- =====================================================================
-- Decisión del usuario (2026-12-08): se mantienen los roles admin y usuario.
-- El usuario solo consulta y no ve los datos personales de los empleados:
-- cédula, contacto, dirección, salud y seguridad social, datos familiares y
-- de emergencia, documentos ni historial.
--
-- Se usa el mismo patrón que trabajadores_salario / trabajadores_bancario:
-- tabla 1 a 1 con RLS solo admin. Al usuario los embebidos le llegan en null
-- (no hay error), y en `trabajadores` quedan nombre, cargo, área, estado,
-- foto y fechas de ingreso y nacimiento (estas se usan en el calendario).
-- Las columnas viejas se quitan en la 21, después de desplegar el código.

CREATE TABLE IF NOT EXISTS public.trabajadores_privado (
  trabajador_id                  bigint PRIMARY KEY REFERENCES public.trabajadores(id) ON DELETE CASCADE,
  cedula                         varchar(20) NOT NULL UNIQUE,
  tipo_documento                 varchar(10) DEFAULT 'CC',
  email                          varchar(255) UNIQUE,
  telefono                       varchar(20),
  direccion                      text,
  ciudad                         varchar(100),
  departamento                   varchar(100),
  departamento_residencia        varchar(100),
  barrio                         varchar(100),
  estado_civil                   varchar(50),
  nacionalidad                   varchar(100) DEFAULT 'Colombiana',
  genero                         varchar(20),
  lugar_nacimiento               varchar(100),
  rh                             varchar(5),
  eps                            varchar(100),
  arl                            varchar(100),
  afp                            varchar(100),
  fondo_pension                  varchar(100),
  caja_compensacion              varchar(100),
  tipo_contrato                  varchar(50),
  nivel_educativo                varchar(50),
  profesion                      varchar(100),
  observaciones                  text,
  notas                          text,
  contacto_emergencia            varchar(200),
  contacto_emergencia_nombre     varchar(200),
  contacto_emergencia_telefono   varchar(20),
  contacto_emergencia_parentesco varchar(50),
  telefono_emergencia            varchar(20),
  parentesco_emergencia          varchar(50),
  updated_at                     timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.trabajadores_privado ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trabajadores_privado FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trabajadores_privado TO authenticated;
GRANT ALL ON public.trabajadores_privado TO service_role;

DROP POLICY IF EXISTS "Privado admin select" ON public.trabajadores_privado;
DROP POLICY IF EXISTS "Privado admin insert" ON public.trabajadores_privado;
DROP POLICY IF EXISTS "Privado admin update" ON public.trabajadores_privado;
DROP POLICY IF EXISTS "Privado admin delete" ON public.trabajadores_privado;
CREATE POLICY "Privado admin select" ON public.trabajadores_privado FOR SELECT TO authenticated USING (public.es_admin());
CREATE POLICY "Privado admin insert" ON public.trabajadores_privado FOR INSERT TO authenticated WITH CHECK (public.es_admin());
CREATE POLICY "Privado admin update" ON public.trabajadores_privado FOR UPDATE TO authenticated USING (public.es_admin()) WITH CHECK (public.es_admin());
CREATE POLICY "Privado admin delete" ON public.trabajadores_privado FOR DELETE TO authenticated USING (public.es_admin());

-- Sin trigger de auditoría (audit_trigger_func exige columna id, y así los
-- datos personales no se copian a audit_log), igual que salario y bancario.

INSERT INTO public.trabajadores_privado (
  trabajador_id, cedula, tipo_documento, email, telefono, direccion, ciudad, departamento,
  departamento_residencia, barrio, estado_civil, nacionalidad, genero, lugar_nacimiento, rh,
  eps, arl, afp, fondo_pension, caja_compensacion, tipo_contrato, nivel_educativo, profesion,
  observaciones, notas, contacto_emergencia, contacto_emergencia_nombre, contacto_emergencia_telefono,
  contacto_emergencia_parentesco, telefono_emergencia, parentesco_emergencia)
SELECT id, cedula, tipo_documento, email, telefono, direccion, ciudad, departamento,
  departamento_residencia, barrio, estado_civil, nacionalidad, genero, lugar_nacimiento, rh,
  eps, arl, afp, fondo_pension, caja_compensacion, tipo_contrato, nivel_educativo, profesion,
  observaciones, notas, contacto_emergencia, contacto_emergencia_nombre, contacto_emergencia_telefono,
  contacto_emergencia_parentesco, telefono_emergencia, parentesco_emergencia
FROM public.trabajadores
ON CONFLICT (trabajador_id) DO NOTHING;

-- Documentos e historial de trabajadores: lectura solo admin
DROP POLICY IF EXISTS "select_documentos_trabajadores" ON public.documentos_trabajadores;
DROP POLICY IF EXISTS "all_select_documentos_trabajadores" ON public.documentos_trabajadores;
DROP POLICY IF EXISTS "Documentos trabajadores admin select" ON public.documentos_trabajadores;
CREATE POLICY "Documentos trabajadores admin select" ON public.documentos_trabajadores FOR SELECT TO authenticated USING (public.es_admin());

DROP POLICY IF EXISTS "select_historial_trabajadores" ON public.historial_trabajadores;
DROP POLICY IF EXISTS "all_select_historial" ON public.historial_trabajadores;
DROP POLICY IF EXISTS "Historial trabajadores admin select" ON public.historial_trabajadores;
CREATE POLICY "Historial trabajadores admin select" ON public.historial_trabajadores FOR SELECT TO authenticated USING (public.es_admin());

-- Archivos de documentos de trabajadores: lectura solo admin
DROP POLICY IF EXISTS "Lectura documentos trabajadores autenticados" ON storage.objects;
DROP POLICY IF EXISTS "all_select_doc_trabajadores" ON storage.objects;
DROP POLICY IF EXISTS "documentos_trabajadores_admin_select" ON storage.objects;
CREATE POLICY "documentos_trabajadores_admin_select" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'documentos-trabajadores' AND public.es_admin());

-- La vista de alertas toma la cédula de la tabla privada (sigue security_invoker)
CREATE OR REPLACE VIEW public.vw_alertas_documentos WITH (security_invoker = true) AS
 SELECT 'trabajador'::text AS tipo_entidad,
    d.id AS documento_id,
    t.id AS entidad_id,
    concat(t.nombre, ' ', t.primer_apellido, COALESCE(concat(' ', t.segundo_apellido), ''::text)) AS nombre_entidad,
    p.cedula AS entidad_identificador,
    td.nombre AS tipo_documento,
    d.numero_documento,
    d.fecha_emision,
    d.fecha_vencimiento,
    (d.fecha_vencimiento - CURRENT_DATE) AS dias_para_vencer,
        CASE
            WHEN (d.fecha_vencimiento IS NULL) THEN 'VIGENTE'::text
            WHEN (d.fecha_vencimiento < CURRENT_DATE) THEN 'VENCIDO'::text
            WHEN ((d.fecha_vencimiento - CURRENT_DATE) <= 15) THEN 'CRITICO'::text
            WHEN ((d.fecha_vencimiento - CURRENT_DATE) <= 30) THEN 'PROXIMO'::text
            ELSE 'VIGENTE'::text
        END AS estado_alerta
   FROM documentos_trabajadores d
     JOIN trabajadores t ON t.id = d.trabajador_id
     LEFT JOIN trabajadores_privado p ON p.trabajador_id = t.id
     LEFT JOIN tipos_documentos_trabajador td ON td.id = d.tipo_documento_id
  WHERE t.fecha_salida IS NULL;

-- (20b) Transición: el código nuevo ya no escribe la cédula en trabajadores.
ALTER TABLE public.trabajadores ALTER COLUMN cedula DROP NOT NULL;
