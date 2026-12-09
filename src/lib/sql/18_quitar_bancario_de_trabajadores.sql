-- =====================================================================
-- 18 · Quitar banco / tipo_cuenta / numero_cuenta de public.trabajadores
-- =====================================================================
-- Los datos viven ahora en public.trabajadores_bancario (solo admin, ver 16).
-- Se aplica después de desplegar el código que ya no usa estas columnas.
ALTER TABLE public.trabajadores
  DROP COLUMN IF EXISTS banco,
  DROP COLUMN IF EXISTS tipo_cuenta,
  DROP COLUMN IF EXISTS numero_cuenta;
