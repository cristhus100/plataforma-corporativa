-- =====================================================================
-- 16 · Limpieza de tablas legadas + datos bancarios solo admin (Fase 6)
-- Autorizado por el usuario el 2026-12-08.
-- =====================================================================

-- 1) Tablas de un sistema anterior (cotizaciones/productos/usuarios propios)
--    que la aplicación no usa. Las 6 primeras están vacías; `usuarios` tenía
--    1 fila con un hash de contraseña del sistema viejo (no existe en Auth).
--    CASCADE quita solo las llaves foráneas que apuntaban a ellas
--    (comunicados.autor_id y documentos_maquinaria.subido_por conservan su valor).
DROP TABLE IF EXISTS public.cotizacion_items CASCADE;
DROP TABLE IF EXISTS public.cotizaciones CASCADE;
DROP TABLE IF EXISTS public.productos CASCADE;
DROP TABLE IF EXISTS public.categorias_productos CASCADE;
DROP TABLE IF EXISTS public.clientes CASCADE;
DROP TABLE IF EXISTS public.documentos CASCADE;
DROP TABLE IF EXISTS public.usuarios CASCADE;

-- 2) Datos bancarios fuera de `trabajadores` (que puede leer cualquier
--    usuario con sesión). Misma idea que trabajadores_salario.
CREATE TABLE IF NOT EXISTS public.trabajadores_bancario (
  trabajador_id  bigint PRIMARY KEY REFERENCES public.trabajadores(id) ON DELETE CASCADE,
  banco          varchar(100),
  tipo_cuenta    varchar(20) CHECK (tipo_cuenta IN ('ahorros', 'corriente')),
  numero_cuenta  varchar(30),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.trabajadores_bancario ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Bancario admin select" ON public.trabajadores_bancario;
DROP POLICY IF EXISTS "Bancario admin insert" ON public.trabajadores_bancario;
DROP POLICY IF EXISTS "Bancario admin update" ON public.trabajadores_bancario;
DROP POLICY IF EXISTS "Bancario admin delete" ON public.trabajadores_bancario;
CREATE POLICY "Bancario admin select" ON public.trabajadores_bancario FOR SELECT TO authenticated USING (public.es_admin());
CREATE POLICY "Bancario admin insert" ON public.trabajadores_bancario FOR INSERT TO authenticated WITH CHECK (public.es_admin());
CREATE POLICY "Bancario admin update" ON public.trabajadores_bancario FOR UPDATE TO authenticated USING (public.es_admin()) WITH CHECK (public.es_admin());
CREATE POLICY "Bancario admin delete" ON public.trabajadores_bancario FOR DELETE TO authenticated USING (public.es_admin());

REVOKE ALL ON public.trabajadores_bancario FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trabajadores_bancario TO authenticated;
GRANT ALL ON public.trabajadores_bancario TO service_role;

INSERT INTO public.trabajadores_bancario (trabajador_id, banco, tipo_cuenta, numero_cuenta)
SELECT id, nullif(btrim(banco), ''),
       CASE WHEN lower(btrim(tipo_cuenta)) IN ('ahorros', 'corriente') THEN lower(btrim(tipo_cuenta)) END,
       nullif(btrim(numero_cuenta), '')
  FROM public.trabajadores
 WHERE coalesce(banco, '') <> '' OR coalesce(numero_cuenta, '') <> '' OR coalesce(tipo_cuenta, '') <> ''
ON CONFLICT (trabajador_id) DO NOTHING;

-- 3) Las columnas banco/tipo_cuenta/numero_cuenta de `trabajadores` se
--    eliminan en la migración 17, después de desplegar el código que ya
--    usa la tabla nueva.
