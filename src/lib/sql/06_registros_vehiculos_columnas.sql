-- ============================================================
-- 06 — Columnas faltantes en registros_vehiculos
-- El QR de vehículos guardaba cédula, turno y galones en columnas que
-- no existían: el insert fallaba y la página mostraba éxito igual.
-- Cambio aditivo (columnas opcionales), no modifica datos existentes.
-- ============================================================

ALTER TABLE public.registros_vehiculos
  ADD COLUMN IF NOT EXISTS operador_cedula TEXT,
  ADD COLUMN IF NOT EXISTS turno TEXT,
  ADD COLUMN IF NOT EXISTS tanqueo_galones NUMERIC(10,2);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'registros_vehiculos_turno_check') THEN
    ALTER TABLE public.registros_vehiculos
      ADD CONSTRAINT registros_vehiculos_turno_check CHECK (turno IS NULL OR turno IN ('A','B','C'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'registros_vehiculos_tanqueo_check') THEN
    ALTER TABLE public.registros_vehiculos
      ADD CONSTRAINT registros_vehiculos_tanqueo_check CHECK (tanqueo_galones IS NULL OR tanqueo_galones > 0);
  END IF;
END $$;

-- El panel de vehículos (TabMantenimiento / TabHistorial) registra cambios de
-- aceite y filtro igual que maquinaria, pero estas columnas no existían.
ALTER TABLE public.registros_vehiculos
  ADD COLUMN IF NOT EXISTS es_cambio_aceite BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS es_cambio_filtro_combustible BOOLEAN DEFAULT false;

ALTER TABLE public.vehiculos
  ADD COLUMN IF NOT EXISTS ultimo_cambio_aceite_horometro NUMERIC,
  ADD COLUMN IF NOT EXISTS ultimo_cambio_aceite_fecha DATE,
  ADD COLUMN IF NOT EXISTS ultimo_cambio_aceite_operador TEXT,
  ADD COLUMN IF NOT EXISTS ultimo_cambio_filtro_combustible_horometro NUMERIC,
  ADD COLUMN IF NOT EXISTS ultimo_cambio_filtro_combustible_fecha DATE,
  ADD COLUMN IF NOT EXISTS ultimo_cambio_filtro_combustible_operador TEXT;
