-- ============================================
-- MIGRACIÓN 05: es_admin() con tabla calificada
-- Aplicada el 2026-12-07 vía MCP de Supabase.
--
-- En producción es_admin() tenía SET search_path = '' pero consultaba
-- "perfiles" sin esquema → fallaba siempre ("relation perfiles does not
-- exist") y rompía toda política que la usara (nómina, contabilidad,
-- facturación, escrituras admin). El repo (rls_policies.sql) ya la tenía
-- correcta; esta migración alinea la base de datos.
-- ============================================

CREATE OR REPLACE FUNCTION public.es_admin()
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.perfiles
    WHERE user_id = auth.uid() AND rol = 'admin'
  );
END;
$function$;
