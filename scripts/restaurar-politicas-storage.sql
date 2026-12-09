-- Reglas de acceso a Storage (storage.objects), tal como están en producción
-- al 2026-12-08. No viajan en el respaldo de la base (pg_dump del esquema
-- public), así que tras restaurar en un proyecto nuevo se corren aquí, en el
-- SQL Editor de Supabase, DESPUÉS de restaurar public (usan public.es_admin()).
-- Se puede correr varias veces: borra y vuelve a crear cada regla.
-- Si se cambian las reglas en producción, actualizar este archivo.

DROP POLICY IF EXISTS "Lectura documentos maquinaria autenticados" ON storage.objects;
CREATE POLICY "Lectura documentos maquinaria autenticados" ON storage.objects AS PERMISSIVE FOR SELECT TO authenticated
  USING ((bucket_id = 'documentos-maquinaria'::text));

DROP POLICY IF EXISTS "Lectura pública fotos maquinaria" ON storage.objects;
CREATE POLICY "Lectura pública fotos maquinaria" ON storage.objects AS PERMISSIVE FOR SELECT TO public
  USING ((bucket_id = 'fotos-maquinaria'::text));

DROP POLICY IF EXISTS all_select_doc_vehiculos ON storage.objects;
CREATE POLICY all_select_doc_vehiculos ON storage.objects AS PERMISSIVE FOR SELECT TO authenticated
  USING ((bucket_id = 'documentos-vehiculos'::text));

DROP POLICY IF EXISTS all_select_fotos_maquinaria ON storage.objects;
CREATE POLICY all_select_fotos_maquinaria ON storage.objects AS PERMISSIVE FOR SELECT TO authenticated
  USING ((bucket_id = 'fotos-maquinaria'::text));

DROP POLICY IF EXISTS archivos_admin_delete ON storage.objects;
CREATE POLICY archivos_admin_delete ON storage.objects AS PERMISSIVE FOR DELETE TO authenticated
  USING (((bucket_id = ANY (ARRAY['fotos-maquinaria'::text, 'documentos-maquinaria'::text, 'documentos-trabajadores'::text, 'documentos-vehiculos'::text])) AND es_admin()));

DROP POLICY IF EXISTS archivos_admin_insert ON storage.objects;
CREATE POLICY archivos_admin_insert ON storage.objects AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (((bucket_id = ANY (ARRAY['fotos-maquinaria'::text, 'documentos-maquinaria'::text, 'documentos-trabajadores'::text, 'documentos-vehiculos'::text])) AND es_admin()));

DROP POLICY IF EXISTS archivos_admin_update ON storage.objects;
CREATE POLICY archivos_admin_update ON storage.objects AS PERMISSIVE FOR UPDATE TO authenticated
  USING (((bucket_id = ANY (ARRAY['fotos-maquinaria'::text, 'documentos-maquinaria'::text, 'documentos-trabajadores'::text, 'documentos-vehiculos'::text])) AND es_admin()))
  WITH CHECK (((bucket_id = ANY (ARRAY['fotos-maquinaria'::text, 'documentos-maquinaria'::text, 'documentos-trabajadores'::text, 'documentos-vehiculos'::text])) AND es_admin()));

DROP POLICY IF EXISTS documentos_trabajadores_admin_select ON storage.objects;
CREATE POLICY documentos_trabajadores_admin_select ON storage.objects AS PERMISSIVE FOR SELECT TO authenticated
  USING (((bucket_id = 'documentos-trabajadores'::text) AND es_admin()));
