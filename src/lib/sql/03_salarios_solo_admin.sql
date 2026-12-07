-- ============================================
-- MIGRACIÓN 03: SALARIOS EN TABLA APARTE, SOLO ADMIN
-- Ejecutar en el SQL Editor de Supabase DESPUÉS de 02_lectura_solo_admin.sql.
--
-- Problema: trabajadores.salario era legible por cualquier usuario con sesión
-- (RLS filtra filas, no columnas, y trabajadores la necesitan turnos, etc.).
-- Solución: el salario vive en trabajadores_salario, legible solo por admin.
--
-- ⚠ IRREVERSIBLE: al final se ELIMINA la columna trabajadores.salario.
--   Haz un respaldo antes (Database → Backups, o exporta la tabla a CSV).
--   Todo corre en una transacción: si la copia no cuadra, no se borra nada.
-- Idempotente: si la columna ya no existe, solo (re)crea tabla y políticas.
-- ============================================

BEGIN;

-- 1. Tabla nueva
CREATE TABLE IF NOT EXISTS public.trabajadores_salario (
  trabajador_id BIGINT PRIMARY KEY REFERENCES public.trabajadores(id) ON DELETE CASCADE,
  salario NUMERIC(15,2) NOT NULL CHECK (salario >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. RLS: todo solo admin
ALTER TABLE public.trabajadores_salario ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Salarios admin select" ON public.trabajadores_salario;
CREATE POLICY "Salarios admin select" ON public.trabajadores_salario
  FOR SELECT TO authenticated USING (es_admin());

DROP POLICY IF EXISTS "Salarios admin insert" ON public.trabajadores_salario;
CREATE POLICY "Salarios admin insert" ON public.trabajadores_salario
  FOR INSERT TO authenticated WITH CHECK (es_admin());

DROP POLICY IF EXISTS "Salarios admin update" ON public.trabajadores_salario;
CREATE POLICY "Salarios admin update" ON public.trabajadores_salario
  FOR UPDATE TO authenticated USING (es_admin()) WITH CHECK (es_admin());

DROP POLICY IF EXISTS "Salarios admin delete" ON public.trabajadores_salario;
CREATE POLICY "Salarios admin delete" ON public.trabajadores_salario
  FOR DELETE TO authenticated USING (es_admin());

-- 3. updated_at automático
CREATE OR REPLACE FUNCTION public.update_trabajadores_salario_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_trabajadores_salario_updated_at ON public.trabajadores_salario;
CREATE TRIGGER trg_trabajadores_salario_updated_at
  BEFORE UPDATE ON public.trabajadores_salario
  FOR EACH ROW EXECUTE FUNCTION public.update_trabajadores_salario_updated_at();

-- 4. Auditoría de cambios de salario (audit_log es solo admin).
--    audit_trigger_func usa NEW.id / OLD.id y esta tabla no tiene "id",
--    así que usa una función propia que guarda trabajador_id como record_id.
CREATE OR REPLACE FUNCTION public.audit_trabajadores_salario_func()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  _user_id UUID := auth.uid();
  _user_email TEXT := (SELECT email FROM auth.users WHERE id = auth.uid());
BEGIN
  IF TG_OP = 'DELETE' THEN
    INSERT INTO public.audit_log (table_name, operation, record_id, old_data, user_id, user_email)
    VALUES (TG_TABLE_NAME, TG_OP, OLD.trabajador_id, row_to_json(OLD)::jsonb, _user_id, _user_email);
    RETURN OLD;
  END IF;

  INSERT INTO public.audit_log (table_name, operation, record_id, old_data, new_data, user_id, user_email)
  VALUES (
    TG_TABLE_NAME, TG_OP, NEW.trabajador_id,
    CASE WHEN TG_OP = 'UPDATE' THEN row_to_json(OLD)::jsonb END,
    row_to_json(NEW)::jsonb, _user_id, _user_email
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS audit_trabajadores_salario ON public.trabajadores_salario;
CREATE TRIGGER audit_trabajadores_salario
  AFTER INSERT OR UPDATE OR DELETE ON public.trabajadores_salario
  FOR EACH ROW EXECUTE FUNCTION public.audit_trabajadores_salario_func();

-- 5. Copiar salarios existentes, verificar y eliminar la columna vieja
DO $$
DECLARE
  _origen INT;
  _copiados INT;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'trabajadores' AND column_name = 'salario'
  ) THEN
    INSERT INTO public.trabajadores_salario (trabajador_id, salario)
    SELECT id, salario FROM public.trabajadores WHERE salario IS NOT NULL
    ON CONFLICT (trabajador_id) DO UPDATE SET salario = EXCLUDED.salario;

    SELECT count(*) INTO _origen FROM public.trabajadores WHERE salario IS NOT NULL;
    SELECT count(*) INTO _copiados
    FROM public.trabajadores t
    JOIN public.trabajadores_salario s ON s.trabajador_id = t.id
    WHERE t.salario IS NOT NULL AND s.salario = t.salario;

    IF _origen <> _copiados THEN
      RAISE EXCEPTION 'Copia de salarios incompleta (% de %). No se eliminó nada.', _copiados, _origen;
    END IF;

    RAISE NOTICE 'Salarios copiados: %', _copiados;
    ALTER TABLE public.trabajadores DROP COLUMN salario;
  END IF;
END $$;

-- 6. El historial del trabajador (visible a todos) guardaba los montos
--    de cada cambio de salario en texto. Se ocultan los montos.
UPDATE public.historial_trabajadores
SET descripcion = regexp_replace(
  descripcion,
  'Salario: "[^"]*" → "[^"]*"',
  'Salario: (actualizado)',
  'g'
)
WHERE descripcion LIKE '%Salario: "%';

COMMIT;

-- ============================================
-- VERIFICACIÓN (ejecutar aparte)
-- ============================================
-- Debe devolver 0 filas (la columna ya no existe):
-- SELECT column_name FROM information_schema.columns
-- WHERE table_schema = 'public' AND table_name = 'trabajadores' AND column_name = 'salario';
--
-- Salarios migrados:
-- SELECT count(*) FROM public.trabajadores_salario;
