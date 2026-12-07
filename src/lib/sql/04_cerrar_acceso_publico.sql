-- ============================================
-- MIGRACIÓN 04: CERRAR ACCESO PÚBLICO (SIN SESIÓN)
-- Aplicada el 2026-12-07 vía MCP de Supabase.
--
-- Hallazgo: políticas viejas "TO public" con USING (true) dejaban a
-- cualquiera con la llave anon (incluida en el JS de la app) leer,
-- modificar y borrar trabajadores, maquinaria, documentos de
-- trabajadores (incluidos los archivos), historial, cargos, etc.
-- Las políticas son permisivas (se suman con OR), así que anulaban
-- todas las restricciones es_admin().
--
-- No borra datos. Idempotente.
-- Se conservan temporalmente las políticas anon_* que usa el QR de
-- cambio de aceite; se eliminan cuando ese QR pase a server action.
-- ============================================

BEGIN;

-- 1. Políticas abiertas al público (anon + authenticated)
DROP POLICY IF EXISTS "acceso_total_cargos" ON public.cargos;
DROP POLICY IF EXISTS "Permitir eliminación cargos" ON public.cargos;
DROP POLICY IF EXISTS "Permitir inserción cargos" ON public.cargos;
DROP POLICY IF EXISTS "Permitir lectura pública cargos" ON public.cargos;
DROP POLICY IF EXISTS "Permitir actualización cargos" ON public.cargos;

DROP POLICY IF EXISTS "acceso_total_departamentos" ON public.departamentos;
DROP POLICY IF EXISTS "Permitir eliminación departamentos" ON public.departamentos;
DROP POLICY IF EXISTS "Permitir inserción departamentos" ON public.departamentos;
DROP POLICY IF EXISTS "Permitir lectura pública departamentos" ON public.departamentos;
DROP POLICY IF EXISTS "Permitir actualización departamentos" ON public.departamentos;

DROP POLICY IF EXISTS "acceso_total_comunicados" ON public.comunicados;
DROP POLICY IF EXISTS "Permitir eliminación comunicados" ON public.comunicados;
DROP POLICY IF EXISTS "Permitir inserción comunicados" ON public.comunicados;
DROP POLICY IF EXISTS "Permitir lectura pública comunicados" ON public.comunicados;
DROP POLICY IF EXISTS "Permitir actualización comunicados" ON public.comunicados;

DROP POLICY IF EXISTS "acceso_total_trabajadores" ON public.trabajadores;
DROP POLICY IF EXISTS "Permitir eliminación trabajadores" ON public.trabajadores;
DROP POLICY IF EXISTS "Permitir inserción trabajadores" ON public.trabajadores;
DROP POLICY IF EXISTS "Permitir lectura pública trabajadores" ON public.trabajadores;
DROP POLICY IF EXISTS "Permitir actualización trabajadores" ON public.trabajadores;

DROP POLICY IF EXISTS "Acceso público temporal maquinaria" ON public.maquinaria;
DROP POLICY IF EXISTS "Permitir delete público en maquinaria" ON public.maquinaria;
DROP POLICY IF EXISTS "Permitir insert público en maquinaria" ON public.maquinaria;
DROP POLICY IF EXISTS "Permitir lectura pública en maquinaria" ON public.maquinaria;
DROP POLICY IF EXISTS "Permitir update público en maquinaria" ON public.maquinaria;

DROP POLICY IF EXISTS "Acceso temporal documentos_trabajadores" ON public.documentos_trabajadores;
DROP POLICY IF EXISTS "Acceso temporal historial_trabajadores" ON public.historial_trabajadores;

-- Tablas que la app no usa (quedan sin acceso por API; los datos se conservan)
DROP POLICY IF EXISTS "acceso_total_usuarios" ON public.usuarios;
DROP POLICY IF EXISTS "Permitir eliminación usuarios" ON public.usuarios;
DROP POLICY IF EXISTS "Permitir inserción usuarios" ON public.usuarios;
DROP POLICY IF EXISTS "Permitir lectura pública usuarios" ON public.usuarios;
DROP POLICY IF EXISTS "Permitir actualización usuarios" ON public.usuarios;
DROP POLICY IF EXISTS "acceso_total_clientes" ON public.clientes;
DROP POLICY IF EXISTS "acceso_total_productos" ON public.productos;
DROP POLICY IF EXISTS "acceso_total_categorias_productos" ON public.categorias_productos;
DROP POLICY IF EXISTS "acceso_total_cotizaciones" ON public.cotizaciones;
DROP POLICY IF EXISTS "acceso_total_cotizacion_items" ON public.cotizacion_items;
DROP POLICY IF EXISTS "acceso_total_documentos" ON public.documentos;
DROP POLICY IF EXISTS "Permitir eliminación documentos" ON public.documentos;
DROP POLICY IF EXISTS "Permitir inserción documentos" ON public.documentos;
DROP POLICY IF EXISTS "Permitir lectura pública documentos" ON public.documentos;
DROP POLICY IF EXISTS "Permitir actualización documentos" ON public.documentos;
DROP POLICY IF EXISTS "tipos_documento_demo_all" ON public.tipos_documento;
DROP POLICY IF EXISTS "tipos_documento_public_read" ON public.tipos_documento;
DROP POLICY IF EXISTS "tipos_documento_select_auth" ON public.tipos_documento;
CREATE POLICY "tipos_documento_select_auth" ON public.tipos_documento
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Permitir lectura pública de tipos_maquinaria" ON public.tipos_maquinaria;

-- 2. Políticas de usuarios con sesión que anulaban es_admin() (USING true)
DROP POLICY IF EXISTS "all_insert_trabajadores" ON public.trabajadores;
DROP POLICY IF EXISTS "all_update_trabajadores" ON public.trabajadores;
DROP POLICY IF EXISTS "all_insert_maquinaria" ON public.maquinaria;
DROP POLICY IF EXISTS "all_update_maquinaria" ON public.maquinaria;
DROP POLICY IF EXISTS "all_insert_comunicados" ON public.comunicados;
DROP POLICY IF EXISTS "all_insert_documentos_trabajadores" ON public.documentos_trabajadores;
DROP POLICY IF EXISTS "all_delete_documentos_trabajadores" ON public.documentos_trabajadores;
DROP POLICY IF EXISTS "all_insert_historial" ON public.historial_trabajadores;
DROP POLICY IF EXISTS "all_insert_registros_horometro" ON public.registros_horometro;
DROP POLICY IF EXISTS "usuarios_pueden_insertar_registros" ON public.registros_horometro;

-- 3. Políticas admin que faltaban (la app las necesita)
DROP POLICY IF EXISTS "admin_insert_tipos_maquinaria" ON public.tipos_maquinaria;
CREATE POLICY "admin_insert_tipos_maquinaria" ON public.tipos_maquinaria
  FOR INSERT TO authenticated WITH CHECK (es_admin());
DROP POLICY IF EXISTS "admin_update_tipos_maquinaria" ON public.tipos_maquinaria;
CREATE POLICY "admin_update_tipos_maquinaria" ON public.tipos_maquinaria
  FOR UPDATE TO authenticated USING (es_admin()) WITH CHECK (es_admin());
DROP POLICY IF EXISTS "admin_delete_tipos_maquinaria" ON public.tipos_maquinaria;
CREATE POLICY "admin_delete_tipos_maquinaria" ON public.tipos_maquinaria
  FOR DELETE TO authenticated USING (es_admin());

DROP POLICY IF EXISTS "admin_delete_historial_trabajadores" ON public.historial_trabajadores;
CREATE POLICY "admin_delete_historial_trabajadores" ON public.historial_trabajadores
  FOR DELETE TO authenticated USING (es_admin());

-- 4. Storage: archivos de trabajadores ya no son públicos
DROP POLICY IF EXISTS "Acceso temporal documentos trabajadores" ON storage.objects;
DROP POLICY IF EXISTS "Acceso total fotos-maquinaria" ON storage.objects;
-- (se mantiene "Lectura pública fotos maquinaria": solo lectura de fotos de equipos)

-- 5. Vistas: que respeten RLS del usuario que consulta
ALTER VIEW IF EXISTS public.vw_alertas_maquinaria SET (security_invoker = true);
ALTER VIEW IF EXISTS public.vw_alertas_documentos_maquinaria SET (security_invoker = true);
ALTER VIEW IF EXISTS public.vw_alertas_documentos SET (security_invoker = true);
ALTER VIEW IF EXISTS public.vw_alertas_vehiculos SET (security_invoker = true);
ALTER VIEW IF EXISTS public.vw_ultimas_posiciones SET (security_invoker = true);

-- 6. Funciones de trigger: no deben poder llamarse por /rest/v1/rpc
--    (los triggers siguen funcionando: el permiso EXECUTE no se revisa al dispararse)
REVOKE EXECUTE ON FUNCTION public.audit_trigger_func() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.audit_trabajadores_salario_func() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- 7. search_path fijo en funciones de trigger
DO $$
DECLARE f regprocedure;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN (
        'calcular_estado_documento','generar_codigo_orden_mantenimiento',
        'update_asignaciones_turno_updated_at','update_asistencia_turno_updated_at',
        'update_comprobantes_updated_at','update_documentos_trabajadores_updated_at',
        'update_facturas_updated_at','update_frentes_trabajo_updated_at',
        'update_liquidacion_prestaciones_updated_at','update_nominas_updated_at',
        'update_notas_credito_updated_at','update_notas_debito_updated_at',
        'update_novedades_nomina_updated_at','update_ordenes_mantenimiento_updated_at',
        'update_periodos_nomina_updated_at','update_plan_cuentas_updated_at',
        'update_recibos_caja_updated_at','update_terceros_updated_at',
        'update_tipo_comprobantes_updated_at','update_tipo_documentos_factura_updated_at',
        'update_tipo_novedades_updated_at','update_tipos_turno_updated_at',
        'update_updated_at_column')
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public', f);
  END LOOP;
END $$;

COMMIT;
