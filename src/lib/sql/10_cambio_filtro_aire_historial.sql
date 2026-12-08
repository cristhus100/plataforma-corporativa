-- ============================================================
-- 10 — Historial y técnico del cambio de filtro de aire
-- El aceite y el filtro de combustible ya guardaban quién hizo el cambio y
-- una fila en registros_horometro; el filtro de aire no. Cambio aditivo.
-- ============================================================

ALTER TABLE public.registros_horometro
  ADD COLUMN IF NOT EXISTS es_cambio_filtro_aire BOOLEAN DEFAULT false;

ALTER TABLE public.maquinaria
  ADD COLUMN IF NOT EXISTS ultimo_cambio_filtro_aire_operador TEXT;
