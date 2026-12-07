-- ============================================
-- MIGRACIÓN 01: ENDURECIMIENTO RLS
-- Ejecutar en el SQL Editor de Supabase.
-- Idempotente: puede re-ejecutarse sin efectos adversos.
--
-- Cubre:
--   1. ordenes_mantenimiento (tabla sin RLS)
--   2. novedades_nomina (INSERT/UPDATE sin restricción de rol)
--   3. registro_asistencia_turno (INSERT/UPDATE sin restricción de rol)
--   4. posiciones_maquinaria (INSERT sin restricción de rol)
--   5. checklist_diario_maquinaria (INSERT/UPDATE sin restricción de rol)
--   6. perfiles (admin no puede listar perfiles ajenos)
--   7. audit_log.record_id a BIGINT + vw_audit_resumen con security_invoker
--   8. audit_trigger_func (sin search_path fijo)
-- ============================================

-- ============================================
-- 1. ORDENES DE MANTENIMIENTO — habilitar RLS
-- ============================================
ALTER TABLE IF EXISTS ordenes_mantenimiento ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ordenes select" ON ordenes_mantenimiento;
CREATE POLICY "ordenes select"
  ON ordenes_mantenimiento FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "ordenes insert" ON ordenes_mantenimiento;
CREATE POLICY "ordenes insert"
  ON ordenes_mantenimiento FOR INSERT
  TO authenticated
  WITH CHECK (es_admin());

DROP POLICY IF EXISTS "ordenes update" ON ordenes_mantenimiento;
CREATE POLICY "ordenes update"
  ON ordenes_mantenimiento FOR UPDATE
  TO authenticated
  USING (es_admin())
  WITH CHECK (es_admin());

DROP POLICY IF EXISTS "ordenes delete" ON ordenes_mantenimiento;
CREATE POLICY "ordenes delete"
  ON ordenes_mantenimiento FOR DELETE
  TO authenticated
  USING (es_admin());

-- ============================================
-- 2. NOVEDADES NÓMINA — escritura solo admin
-- ============================================
DROP POLICY IF EXISTS "Novedades nomina insert" ON novedades_nomina;
CREATE POLICY "Novedades nomina insert"
  ON novedades_nomina FOR INSERT
  TO authenticated
  WITH CHECK (es_admin());

DROP POLICY IF EXISTS "Novedades nomina update" ON novedades_nomina;
CREATE POLICY "Novedades nomina update"
  ON novedades_nomina FOR UPDATE
  TO authenticated
  USING (es_admin())
  WITH CHECK (es_admin());

-- ============================================
-- 3. REGISTRO ASISTENCIA TURNO — escritura solo admin
-- ============================================
DROP POLICY IF EXISTS "Asistencia insert" ON registro_asistencia_turno;
CREATE POLICY "Asistencia insert"
  ON registro_asistencia_turno FOR INSERT
  TO authenticated
  WITH CHECK (es_admin());

DROP POLICY IF EXISTS "Asistencia update" ON registro_asistencia_turno;
CREATE POLICY "Asistencia update"
  ON registro_asistencia_turno FOR UPDATE
  TO authenticated
  USING (es_admin())
  WITH CHECK (es_admin());

-- ============================================
-- 4. POSICIONES MAQUINARIA — inserción solo admin
-- ============================================
DROP POLICY IF EXISTS "Usuarios autenticados pueden insertar posiciones" ON posiciones_maquinaria;
CREATE POLICY "Usuarios autenticados pueden insertar posiciones"
  ON posiciones_maquinaria FOR INSERT
  TO authenticated
  WITH CHECK (es_admin());

-- ============================================
-- 5. CHECKLIST DIARIO MAQUINARIA — escritura solo admin
--    (los formularios QR usan service role y bypassean RLS)
-- ============================================
DROP POLICY IF EXISTS "checklist diario insert" ON checklist_diario_maquinaria;
CREATE POLICY "checklist diario insert"
  ON checklist_diario_maquinaria FOR INSERT
  TO authenticated
  WITH CHECK (es_admin());

DROP POLICY IF EXISTS "checklist diario update" ON checklist_diario_maquinaria;
CREATE POLICY "checklist diario update"
  ON checklist_diario_maquinaria FOR UPDATE
  TO authenticated
  USING (es_admin())
  WITH CHECK (es_admin());

-- ============================================
-- 6. PERFILES — admin puede listar todos los perfiles
-- ============================================
DROP POLICY IF EXISTS "perfiles_select_admin" ON perfiles;
CREATE POLICY "perfiles_select_admin"
  ON perfiles FOR SELECT
  TO authenticated
  USING (es_admin());

-- ============================================
-- 7. audit_log.record_id → BIGINT (las tablas auditadas usan id BIGSERIAL)
--    Solo actúa si la columna NO es bigint. No usa ALTER COLUMN TYPE porque
--    la vista vw_audit_resumen depende de la columna y Postgres lo rechaza.
--    El valor anterior se conserva en record_id_legacy.
-- ============================================
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'audit_log'
      AND column_name = 'record_id' AND data_type <> 'bigint'
  ) THEN
    DROP VIEW IF EXISTS public.vw_audit_resumen;
    DROP INDEX IF EXISTS public.idx_audit_log_record;
    ALTER TABLE public.audit_log RENAME COLUMN record_id TO record_id_legacy;
    ALTER TABLE public.audit_log ADD COLUMN record_id BIGINT;
    UPDATE public.audit_log
      SET record_id = record_id_legacy::text::bigint
      WHERE record_id_legacy::text ~ '^[0-9]+$';
    CREATE INDEX idx_audit_log_record ON public.audit_log(record_id);
  END IF;
END $$;

-- Vista de auditoría que respeta RLS (security_invoker)
CREATE OR REPLACE VIEW vw_audit_resumen
WITH (security_invoker = true) AS
SELECT id, table_name, operation, record_id, user_email, created_at
FROM audit_log
ORDER BY created_at DESC
LIMIT 500;

-- ============================================
-- 8. FUNCIÓN DE AUDITORÍA — search_path fijo
-- ============================================

CREATE OR REPLACE FUNCTION audit_trigger_func()
RETURNS TRIGGER AS $$
DECLARE
  _user_id UUID;
  _user_email TEXT;
BEGIN
  _user_id := auth.uid();
  _user_email := (SELECT email FROM auth.users WHERE id = auth.uid());

  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.audit_log (table_name, operation, record_id, new_data, user_id, user_email)
    VALUES (TG_TABLE_NAME, 'INSERT', NEW.id, row_to_json(NEW)::jsonb, _user_id, _user_email);
    RETURN NEW;

  ELSIF TG_OP = 'UPDATE' THEN
    INSERT INTO public.audit_log (table_name, operation, record_id, old_data, new_data, user_id, user_email)
    VALUES (TG_TABLE_NAME, 'UPDATE', NEW.id, row_to_json(OLD)::jsonb, row_to_json(NEW)::jsonb, _user_id, _user_email);
    RETURN NEW;

  ELSIF TG_OP = 'DELETE' THEN
    INSERT INTO public.audit_log (table_name, operation, record_id, old_data, user_id, user_email)
    VALUES (TG_TABLE_NAME, 'DELETE', OLD.id, row_to_json(OLD)::jsonb, _user_id, _user_email);
    RETURN OLD;
  END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER
   SET search_path = '';