-- =====================================================================
-- 12 · Saldo real por factura (Fase 4)
-- La cartera calculaba saldo = total (ignoraba abonos y notas).
-- security_invoker: la vista respeta la RLS del usuario (solo admin).
-- =====================================================================
CREATE OR REPLACE VIEW public.v_saldo_facturas
WITH (security_invoker = true) AS
SELECT
  f.id AS factura_id,
  coalesce(nd.total, 0) AS total_notas_debito,
  coalesce(nc.total, 0) AS total_notas_credito,
  coalesce(rc.total, 0) AS total_pagado,
  round(f.total + coalesce(nd.total, 0) - coalesce(nc.total, 0) - coalesce(rc.total, 0), 2) AS saldo
FROM public.facturas f
LEFT JOIN (SELECT factura_id, sum(total) AS total FROM public.notas_debito
           WHERE activo AND estado <> 'anulada' GROUP BY factura_id) nd ON nd.factura_id = f.id
LEFT JOIN (SELECT factura_id, sum(total) AS total FROM public.notas_credito
           WHERE activo AND estado <> 'anulada' GROUP BY factura_id) nc ON nc.factura_id = f.id
LEFT JOIN (SELECT factura_id, sum(valor_aplicado) AS total FROM public.recibos_caja
           WHERE activo GROUP BY factura_id) rc ON rc.factura_id = f.id;

REVOKE ALL ON public.v_saldo_facturas FROM PUBLIC, anon;
GRANT SELECT ON public.v_saldo_facturas TO authenticated, service_role;
