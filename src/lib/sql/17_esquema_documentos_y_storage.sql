-- =====================================================================
-- 17 · Columnas que la aplicación usa y no existían + Storage solo admin
-- =====================================================================

-- 1) documentos_maquinaria: la pantalla guarda nombre_archivo, ruta_archivo,
--    tamano_bytes y tipo_mime (igual que documentos_trabajadores), pero la
--    tabla no las tenía y además exigía `nombre`: subir documentos de
--    maquinaria fallaba siempre (la tabla está vacía).
ALTER TABLE public.documentos_maquinaria
  ADD COLUMN IF NOT EXISTS nombre_archivo text,
  ADD COLUMN IF NOT EXISTS ruta_archivo   text,
  ADD COLUMN IF NOT EXISTS tamano_bytes   bigint,
  ADD COLUMN IF NOT EXISTS tipo_mime      text;
ALTER TABLE public.documentos_maquinaria ALTER COLUMN nombre DROP NOT NULL;

-- 2) mantenimientos_vehiculos: la pantalla guarda tipo (preventivo/
--    correctivo), titulo y operador_nombre, y filtra por `tipo`; la tabla no
--    tenía esas columnas (registrar mantenimientos de vehículos fallaba).
ALTER TABLE public.mantenimientos_vehiculos
  ADD COLUMN IF NOT EXISTS tipo            text,
  ADD COLUMN IF NOT EXISTS titulo          text,
  ADD COLUMN IF NOT EXISTS operador_nombre text;
DO $$ BEGIN
  ALTER TABLE public.mantenimientos_vehiculos
    ADD CONSTRAINT mantenimientos_vehiculos_tipo_check CHECK (tipo IS NULL OR tipo IN ('preventivo', 'correctivo'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3) Storage: subir, reemplazar y borrar archivos solo admin. Antes cualquier
--    usuario con sesión podía borrar o sobrescribir documentos de
--    trabajadores, maquinaria y vehículos. La lectura no cambia.
DROP POLICY IF EXISTS "all_delete_fotos_maquinaria" ON storage.objects;
DROP POLICY IF EXISTS "all_delete_doc_vehiculos" ON storage.objects;
DROP POLICY IF EXISTS "Eliminar documentos maquinaria autenticados" ON storage.objects;
DROP POLICY IF EXISTS "Eliminar documentos trabajadores autenticados" ON storage.objects;
DROP POLICY IF EXISTS "Eliminar fotos maquinaria autenticados" ON storage.objects;
DROP POLICY IF EXISTS "all_delete_doc_trabajadores" ON storage.objects;
DROP POLICY IF EXISTS "Subir fotos maquinaria autenticados" ON storage.objects;
DROP POLICY IF EXISTS "all_insert_doc_trabajadores" ON storage.objects;
DROP POLICY IF EXISTS "all_insert_fotos_maquinaria" ON storage.objects;
DROP POLICY IF EXISTS "all_insert_doc_vehiculos" ON storage.objects;
DROP POLICY IF EXISTS "Subir documentos maquinaria autenticados" ON storage.objects;
DROP POLICY IF EXISTS "Subir documentos trabajadores autenticados" ON storage.objects;
DROP POLICY IF EXISTS "Actualizar documentos maquinaria autenticados" ON storage.objects;
DROP POLICY IF EXISTS "Actualizar fotos maquinaria autenticados" ON storage.objects;
DROP POLICY IF EXISTS "Actualizar documentos trabajadores autenticados" ON storage.objects;

DROP POLICY IF EXISTS "archivos_admin_insert" ON storage.objects;
DROP POLICY IF EXISTS "archivos_admin_update" ON storage.objects;
DROP POLICY IF EXISTS "archivos_admin_delete" ON storage.objects;

CREATE POLICY "archivos_admin_insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id IN ('fotos-maquinaria', 'documentos-maquinaria', 'documentos-trabajadores', 'documentos-vehiculos') AND public.es_admin());
CREATE POLICY "archivos_admin_update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id IN ('fotos-maquinaria', 'documentos-maquinaria', 'documentos-trabajadores', 'documentos-vehiculos') AND public.es_admin())
  WITH CHECK (bucket_id IN ('fotos-maquinaria', 'documentos-maquinaria', 'documentos-trabajadores', 'documentos-vehiculos') AND public.es_admin());
CREATE POLICY "archivos_admin_delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id IN ('fotos-maquinaria', 'documentos-maquinaria', 'documentos-trabajadores', 'documentos-vehiculos') AND public.es_admin());

-- 4) (17b) El bucket documentos-vehiculos era público: SOAT, tarjeta de
--    propiedad, etc. se podían abrir sin sesión con el enlace. La app ya
--    descarga con enlaces firmados (createSignedUrl), así que pasa a privado.
--    fotos-maquinaria sigue público a propósito (fotos de equipos).
UPDATE storage.buckets SET public = false WHERE id = 'documentos-vehiculos';