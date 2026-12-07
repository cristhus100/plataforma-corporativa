-- ============================================================
-- 08 — Un checklist diario por máquina por día
-- guardarChecklistMovil detecta el duplicado por el error 23505 de esta
-- restricción. Verificado antes de aplicar: 0 duplicados existentes.
-- ============================================================

ALTER TABLE public.checklist_diario_maquinaria
  ADD CONSTRAINT checklist_diario_maquinaria_maquina_fecha_key UNIQUE (maquinaria_id, fecha);
