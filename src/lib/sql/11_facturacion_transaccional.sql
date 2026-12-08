-- =====================================================================
-- 11 · Facturación y contabilidad transaccionales (Fase 4)
--
-- Antes: el número de factura/nota se calculaba leyendo el último número
-- y sumando 1 (dos usuarios a la vez = número repetido); la factura y sus
-- ítems se guardaban en pasos separados (un fallo dejaba datos a medias);
-- el comprobante contable se numeraba contando TODOS los comprobantes; el
-- estado de la factura tras un pago solo miraba ese pago; el descuento por
-- ítem no se restaba del total.
--
-- Ahora cada operación es UNA función (= una transacción) que reserva el
-- consecutivo con un UPDATE ... RETURNING (bloquea la fila hasta el final)
-- y calcula los valores en el servidor.
--
-- Las funciones son SECURITY INVOKER: las políticas RLS (solo admin) se
-- siguen aplicando, y además validan es_admin() explícitamente.
-- =====================================================================

-- ── Esquema ──────────────────────────────────────────────────────────
ALTER TABLE public.tipo_comprobantes
  ADD COLUMN IF NOT EXISTS consecutivo_actual integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.consecutivos (
  clave      text PRIMARY KEY,
  valor      integer NOT NULL DEFAULT 0 CHECK (valor >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.consecutivos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Consecutivos solo admin" ON public.consecutivos;
CREATE POLICY "Consecutivos solo admin" ON public.consecutivos
  FOR ALL TO authenticated USING (public.es_admin()) WITH CHECK (public.es_admin());
GRANT SELECT, INSERT, UPDATE ON public.consecutivos TO authenticated;
GRANT ALL ON public.consecutivos TO service_role;
INSERT INTO public.consecutivos (clave) VALUES ('recibo_caja') ON CONFLICT DO NOTHING;

-- Integridad (las tablas están vacías al aplicar esta migración)
ALTER TABLE public.facturas DROP CONSTRAINT IF EXISTS facturas_tipo_consecutivo_key;
ALTER TABLE public.facturas ADD CONSTRAINT facturas_tipo_consecutivo_key UNIQUE (tipo_documento_id, consecutivo);

ALTER TABLE public.items_factura DROP CONSTRAINT IF EXISTS items_factura_valores_check;
ALTER TABLE public.items_factura ADD CONSTRAINT items_factura_valores_check CHECK (
  cantidad > 0 AND valor_unitario >= 0 AND descuento_item >= 0
  AND descuento_item <= cantidad * valor_unitario
  AND porcentaje_iva BETWEEN 0 AND 100
);

ALTER TABLE public.recibos_caja DROP CONSTRAINT IF EXISTS recibos_caja_valores_check;
ALTER TABLE public.recibos_caja ADD CONSTRAINT recibos_caja_valores_check CHECK (
  valor_pagado > 0 AND valor_aplicado > 0 AND valor_aplicado <= valor_pagado
);

ALTER TABLE public.notas_credito DROP CONSTRAINT IF EXISTS notas_credito_valores_check;
ALTER TABLE public.notas_credito ADD CONSTRAINT notas_credito_valores_check CHECK (total > 0 AND subtotal >= 0 AND iva >= 0);
ALTER TABLE public.notas_debito DROP CONSTRAINT IF EXISTS notas_debito_valores_check;
ALTER TABLE public.notas_debito ADD CONSTRAINT notas_debito_valores_check CHECK (total > 0 AND subtotal >= 0 AND iva >= 0);

ALTER TABLE public.asientos_contables DROP CONSTRAINT IF EXISTS asientos_contables_valor_check;
ALTER TABLE public.asientos_contables ADD CONSTRAINT asientos_contables_valor_check CHECK (valor > 0);

-- ── Utilidades ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.hoy_colombia()
RETURNS date LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT (now() AT TIME ZONE 'America/Bogota')::date
$$;

-- Saldo = total + notas débito − notas crédito − pagos aplicados
CREATE OR REPLACE FUNCTION public.saldo_factura(p_factura_id bigint)
RETURNS numeric LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT round(
      f.total
    + coalesce((SELECT sum(nd.total) FROM public.notas_debito nd
                WHERE nd.factura_id = f.id AND nd.activo AND nd.estado <> 'anulada'), 0)
    - coalesce((SELECT sum(nc.total) FROM public.notas_credito nc
                WHERE nc.factura_id = f.id AND nc.activo AND nc.estado <> 'anulada'), 0)
    - coalesce((SELECT sum(r.valor_aplicado) FROM public.recibos_caja r
                WHERE r.factura_id = f.id AND r.activo), 0)
  , 2)
  FROM public.facturas f WHERE f.id = p_factura_id
$$;

-- Recalcula estado (pendiente / parcial / pagada) a partir del saldo real
CREATE OR REPLACE FUNCTION public.actualizar_estado_factura(p_factura_id bigint)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_estado text;
  v_saldo  numeric;
  v_pagado numeric;
  v_nuevo  text;
BEGIN
  SELECT estado INTO v_estado FROM public.facturas WHERE id = p_factura_id;
  IF v_estado IS NULL OR v_estado = 'anulada' THEN RETURN v_estado; END IF;

  v_saldo := public.saldo_factura(p_factura_id);
  SELECT coalesce(sum(valor_aplicado), 0) INTO v_pagado
    FROM public.recibos_caja WHERE factura_id = p_factura_id AND activo;

  v_nuevo := CASE
    WHEN v_saldo <= 0 THEN 'pagada'
    WHEN v_pagado > 0 THEN 'parcial'
    ELSE 'pendiente'
  END;

  UPDATE public.facturas
     SET estado = v_nuevo,
         fecha_pago = CASE WHEN v_nuevo = 'pagada'
                           THEN coalesce(fecha_pago, public.hoy_colombia()) ELSE NULL END,
         updated_at = now()
   WHERE id = p_factura_id;
  RETURN v_nuevo;
END $$;

-- ── Crear factura (número + factura + ítems en una transacción) ──────
CREATE OR REPLACE FUNCTION public.crear_factura(p_factura jsonb, p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_tipo      public.tipo_documentos_factura%ROWTYPE;
  v_tercero   public.terceros%ROWTYPE;
  v_consec    integer;
  v_numero    text;
  v_id        bigint;
  v_item      jsonb;
  v_desc_txt  text;
  v_cant      numeric;
  v_vu        numeric;
  v_dcto      numeric;
  v_pct       numeric;
  v_bruto     numeric;
  v_base      numeric;
  v_iva_item  numeric;
  v_subtotal  numeric := 0;
  v_descuento numeric := 0;
  v_base_iva  numeric := 0;
  v_iva       numeric := 0;
  v_emision   date;
  v_venc      date;
  v_n         integer := 0;
BEGIN
  IF NOT public.es_admin() THEN
    RAISE EXCEPTION 'Se requiere rol de administrador' USING ERRCODE = '42501';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'La factura debe tener al menos un ítem';
  END IF;
  IF jsonb_array_length(p_items) > 200 THEN
    RAISE EXCEPTION 'La factura no puede tener más de 200 ítems';
  END IF;

  SELECT * INTO v_tercero FROM public.terceros
   WHERE id = (p_factura->>'tercero_id')::bigint AND activo;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cliente no encontrado o inactivo'; END IF;

  v_emision := coalesce(nullif(p_factura->>'fecha_emision', '')::date, public.hoy_colombia());
  v_venc := coalesce(nullif(p_factura->>'fecha_vencimiento', '')::date,
                     v_emision + coalesce(v_tercero.plazo_credito_dias, 30));
  IF v_venc < v_emision THEN
    RAISE EXCEPTION 'La fecha de vencimiento no puede ser anterior a la de emisión';
  END IF;

  -- Reservar el consecutivo: el UPDATE bloquea la fila del tipo de
  -- documento hasta que termine la transacción (sin números repetidos).
  UPDATE public.tipo_documentos_factura
     SET consecutivo_actual = greatest(coalesce(consecutivo_actual, 0) + 1, coalesce(rango_inicio, 1)),
         updated_at = now()
   WHERE id = (p_factura->>'tipo_documento_id')::bigint
     AND activo AND codigo NOT IN ('NC', 'ND')
  RETURNING * INTO v_tipo;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tipo de documento no válido para facturas'; END IF;

  v_consec := v_tipo.consecutivo_actual;
  IF v_tipo.rango_fin IS NOT NULL AND v_consec > v_tipo.rango_fin THEN
    RAISE EXCEPTION 'Se agotó el rango de numeración autorizado para % (hasta %)', v_tipo.nombre, v_tipo.rango_fin;
  END IF;
  v_numero := v_tipo.prefijo || lpad(v_consec::text, 6, '0');

  INSERT INTO public.facturas (
    tipo_documento_id, numero_factura, prefijo, consecutivo, tercero_id,
    fecha_emision, fecha_vencimiento, subtotal, descuento, base_iva, iva, total,
    estado, notas, orden_servicio, creado_por
  ) VALUES (
    v_tipo.id, v_numero, v_tipo.prefijo, v_consec, v_tercero.id,
    v_emision, v_venc, 0, 0, 0, 0, 0,
    'pendiente', nullif(p_factura->>'notas', ''), nullif(p_factura->>'orden_servicio', ''), auth.uid()
  ) RETURNING id INTO v_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_n := v_n + 1;
    v_desc_txt := btrim(coalesce(v_item->>'descripcion', ''));
    v_cant := coalesce(nullif(v_item->>'cantidad', '')::numeric, 0);
    v_vu   := coalesce(nullif(v_item->>'valor_unitario', '')::numeric, 0);
    v_dcto := coalesce(nullif(v_item->>'descuento_item', '')::numeric, 0);
    v_pct  := coalesce(nullif(v_item->>'porcentaje_iva', '')::numeric, 0);

    IF v_desc_txt = '' THEN RAISE EXCEPTION 'Ítem %: falta la descripción', v_n; END IF;
    IF v_cant <= 0 THEN RAISE EXCEPTION 'Ítem %: la cantidad debe ser mayor a 0', v_n; END IF;
    IF v_vu < 0 THEN RAISE EXCEPTION 'Ítem %: el valor unitario no puede ser negativo', v_n; END IF;
    IF v_pct < 0 OR v_pct > 100 THEN RAISE EXCEPTION 'Ítem %: IVA inválido', v_n; END IF;

    v_bruto := round(v_cant * v_vu, 2);
    v_dcto  := round(v_dcto, 2);
    IF v_dcto < 0 OR v_dcto > v_bruto THEN
      RAISE EXCEPTION 'Ítem %: el descuento debe estar entre 0 y el valor del ítem', v_n;
    END IF;
    v_base     := v_bruto - v_dcto;
    v_iva_item := round(v_base * v_pct / 100, 2);

    INSERT INTO public.items_factura (
      factura_id, codigo_item, descripcion, cantidad, unidad,
      valor_unitario, descuento_item, porcentaje_iva, iva_item
    ) VALUES (
      v_id, nullif(btrim(coalesce(v_item->>'codigo_item', '')), ''), left(v_desc_txt, 500), v_cant,
      coalesce(nullif(btrim(coalesce(v_item->>'unidad', '')), ''), 'UNIDAD'),
      v_vu, v_dcto, v_pct, v_iva_item
    );

    v_subtotal  := v_subtotal + v_bruto;
    v_descuento := v_descuento + v_dcto;
    IF v_pct > 0 THEN v_base_iva := v_base_iva + v_base; END IF;
    v_iva := v_iva + v_iva_item;
  END LOOP;

  IF v_subtotal - v_descuento + v_iva <= 0 THEN
    RAISE EXCEPTION 'El total de la factura debe ser mayor a 0';
  END IF;

  UPDATE public.facturas
     SET subtotal = v_subtotal, descuento = v_descuento, base_iva = v_base_iva,
         iva = v_iva, total = v_subtotal - v_descuento + v_iva
   WHERE id = v_id;

  RETURN jsonb_build_object('id', v_id, 'numero', v_numero,
                            'total', v_subtotal - v_descuento + v_iva);
END $$;

-- ── Registrar pago (recibo de caja) ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.registrar_pago_factura(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_factura  public.facturas%ROWTYPE;
  v_saldo    numeric;
  v_pagado   numeric;
  v_aplicado numeric;
  v_forma    text;
  v_consec   integer;
  v_numero   text;
  v_id       bigint;
  v_estado   text;
BEGIN
  IF NOT public.es_admin() THEN
    RAISE EXCEPTION 'Se requiere rol de administrador' USING ERRCODE = '42501';
  END IF;

  -- Bloquear la factura: dos pagos simultáneos se procesan uno tras otro
  SELECT * INTO v_factura FROM public.facturas
   WHERE id = (p->>'factura_id')::bigint AND activo FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Factura no encontrada'; END IF;
  IF v_factura.estado = 'anulada' THEN RAISE EXCEPTION 'No se puede pagar una factura anulada'; END IF;

  v_saldo := public.saldo_factura(v_factura.id);
  IF v_saldo <= 0 THEN RAISE EXCEPTION 'La factura no tiene saldo pendiente'; END IF;

  v_pagado   := round(coalesce(nullif(p->>'valor_pagado', '')::numeric, 0), 2);
  v_aplicado := round(coalesce(nullif(p->>'valor_aplicado', '')::numeric, v_pagado), 2);
  IF v_pagado <= 0 THEN RAISE EXCEPTION 'El valor del pago debe ser mayor a cero'; END IF;
  IF v_aplicado <= 0 OR v_aplicado > v_pagado THEN
    RAISE EXCEPTION 'El valor aplicado debe estar entre 0 y el valor pagado';
  END IF;
  IF v_aplicado > v_saldo THEN
    RAISE EXCEPTION 'El pago (%) supera el saldo pendiente de la factura (%)',
      to_char(v_aplicado, 'FM999G999G999G990D00'), to_char(v_saldo, 'FM999G999G999G990D00');
  END IF;

  v_forma := coalesce(nullif(p->>'forma_pago', ''), 'transferencia');
  IF v_forma NOT IN ('efectivo', 'transferencia', 'cheque', 'tarjeta_credito', 'tarjeta_debito', 'consignacion') THEN
    RAISE EXCEPTION 'Forma de pago no válida';
  END IF;

  UPDATE public.consecutivos SET valor = valor + 1, updated_at = now()
   WHERE clave = 'recibo_caja' RETURNING valor INTO v_consec;
  IF NOT FOUND THEN
    INSERT INTO public.consecutivos (clave, valor) VALUES ('recibo_caja', 1) RETURNING valor INTO v_consec;
  END IF;
  v_numero := 'RC-' || lpad(v_consec::text, 6, '0');

  INSERT INTO public.recibos_caja (
    numero_recibo, factura_id, tercero_id, fecha_pago, valor_pagado, valor_aplicado,
    forma_pago, numero_comprobante_transaccion, banco_origen, notas, creado_por
  ) VALUES (
    v_numero, v_factura.id, v_factura.tercero_id,
    coalesce(nullif(p->>'fecha_pago', '')::date, public.hoy_colombia()),
    v_pagado, v_aplicado, v_forma,
    nullif(p->>'numero_comprobante_transaccion', ''), nullif(p->>'banco_origen', ''),
    nullif(p->>'notas', ''), auth.uid()
  ) RETURNING id INTO v_id;

  v_estado := public.actualizar_estado_factura(v_factura.id);

  RETURN jsonb_build_object('id', v_id, 'numero_recibo', v_numero, 'estado', v_estado,
                            'saldo', public.saldo_factura(v_factura.id));
END $$;

-- ── Notas crédito / débito ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.crear_nota_factura(p_clase text, p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_factura   public.facturas%ROWTYPE;
  v_tipo      public.tipo_documentos_factura%ROWTYPE;
  v_codigo    text;
  v_subtotal  numeric;
  v_iva       numeric;
  v_total     numeric;
  v_motivo    text;
  v_maximo    numeric;
  v_numero    text;
  v_id        bigint;
  v_estado    text;
BEGIN
  IF NOT public.es_admin() THEN
    RAISE EXCEPTION 'Se requiere rol de administrador' USING ERRCODE = '42501';
  END IF;
  IF p_clase NOT IN ('credito', 'debito') THEN RAISE EXCEPTION 'Clase de nota inválida'; END IF;
  v_codigo := CASE p_clase WHEN 'credito' THEN 'NC' ELSE 'ND' END;

  SELECT * INTO v_factura FROM public.facturas
   WHERE id = (p->>'factura_id')::bigint AND activo FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Factura no encontrada'; END IF;
  IF v_factura.estado = 'anulada' THEN RAISE EXCEPTION 'La factura está anulada'; END IF;

  v_motivo := btrim(coalesce(p->>'motivo', ''));
  IF v_motivo = '' THEN RAISE EXCEPTION 'El motivo es obligatorio'; END IF;

  v_iva      := round(coalesce(nullif(p->>'iva', '')::numeric, 0), 2);
  v_subtotal := round(coalesce(nullif(p->>'subtotal', '')::numeric,
                               nullif(p->>'total', '')::numeric - v_iva, 0), 2);
  IF v_subtotal < 0 OR v_iva < 0 THEN RAISE EXCEPTION 'Los valores no pueden ser negativos'; END IF;
  v_total := v_subtotal + v_iva;
  IF v_total <= 0 THEN RAISE EXCEPTION 'El total de la nota debe ser mayor a 0'; END IF;

  IF p_clase = 'credito' THEN
    -- No se puede acreditar más de lo facturado (total + ND − NC previas)
    SELECT v_factura.total
         + coalesce((SELECT sum(total) FROM public.notas_debito
                     WHERE factura_id = v_factura.id AND activo AND estado <> 'anulada'), 0)
         - coalesce((SELECT sum(total) FROM public.notas_credito
                     WHERE factura_id = v_factura.id AND activo AND estado <> 'anulada'), 0)
      INTO v_maximo;
    IF v_total > v_maximo THEN
      RAISE EXCEPTION 'La nota crédito (%) supera el valor disponible de la factura (%)',
        to_char(v_total, 'FM999G999G999G990D00'), to_char(v_maximo, 'FM999G999G999G990D00');
    END IF;
  END IF;

  UPDATE public.tipo_documentos_factura
     SET consecutivo_actual = greatest(coalesce(consecutivo_actual, 0) + 1, coalesce(rango_inicio, 1)),
         updated_at = now()
   WHERE id = (p->>'tipo_documento_id')::bigint AND activo AND codigo = v_codigo
  RETURNING * INTO v_tipo;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tipo de documento no válido para nota %', p_clase;
  END IF;
  IF v_tipo.rango_fin IS NOT NULL AND v_tipo.consecutivo_actual > v_tipo.rango_fin THEN
    RAISE EXCEPTION 'Se agotó el rango de numeración autorizado para %', v_tipo.nombre;
  END IF;
  v_numero := v_tipo.prefijo || lpad(v_tipo.consecutivo_actual::text, 6, '0');

  IF p_clase = 'credito' THEN
    INSERT INTO public.notas_credito (factura_id, tipo_documento_id, numero_nota, fecha_emision, motivo, subtotal, iva, total)
    VALUES (v_factura.id, v_tipo.id, v_numero, public.hoy_colombia(), left(v_motivo, 1000), v_subtotal, v_iva, v_total)
    RETURNING id INTO v_id;
  ELSE
    INSERT INTO public.notas_debito (factura_id, tipo_documento_id, numero_nota, fecha_emision, motivo, subtotal, iva, total)
    VALUES (v_factura.id, v_tipo.id, v_numero, public.hoy_colombia(), left(v_motivo, 1000), v_subtotal, v_iva, v_total)
    RETURNING id INTO v_id;
  END IF;

  v_estado := public.actualizar_estado_factura(v_factura.id);
  RETURN jsonb_build_object('id', v_id, 'numero', v_numero, 'estado', v_estado);
END $$;

-- ── Comprobante contable con asientos ────────────────────────────────
CREATE OR REPLACE FUNCTION public.crear_comprobante(p jsonb, p_lineas jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_tipo     public.tipo_comprobantes%ROWTYPE;
  v_cuenta   public.plan_cuentas%ROWTYPE;
  v_linea    jsonb;
  v_concepto text;
  v_nat      text;
  v_valor    numeric;
  v_tercero  bigint;
  v_debito   numeric := 0;
  v_credito  numeric := 0;
  v_numero   text;
  v_id       bigint;
  v_n        integer := 0;
BEGIN
  IF NOT public.es_admin() THEN
    RAISE EXCEPTION 'Se requiere rol de administrador' USING ERRCODE = '42501';
  END IF;
  v_concepto := btrim(coalesce(p->>'concepto', ''));
  IF v_concepto = '' THEN RAISE EXCEPTION 'El concepto es obligatorio'; END IF;
  IF p_lineas IS NULL OR jsonb_typeof(p_lineas) <> 'array' OR jsonb_array_length(p_lineas) < 2 THEN
    RAISE EXCEPTION 'El comprobante debe tener al menos dos líneas';
  END IF;
  IF jsonb_array_length(p_lineas) > 500 THEN RAISE EXCEPTION 'Demasiadas líneas (máximo 500)'; END IF;

  -- Validar y totalizar antes de reservar el número
  FOR v_linea IN SELECT value FROM jsonb_array_elements(p_lineas) LOOP
    v_n := v_n + 1;
    v_nat   := v_linea->>'naturaleza';
    v_valor := round(coalesce(nullif(v_linea->>'valor', '')::numeric, 0), 2);
    IF v_nat IS NULL OR v_nat NOT IN ('debito', 'credito') THEN RAISE EXCEPTION 'Línea %: naturaleza inválida', v_n; END IF;
    IF v_valor <= 0 THEN RAISE EXCEPTION 'Línea %: el valor debe ser mayor a 0', v_n; END IF;

    SELECT * INTO v_cuenta FROM public.plan_cuentas WHERE id = nullif(v_linea->>'cuenta_id', '')::bigint;
    IF NOT FOUND THEN RAISE EXCEPTION 'Línea %: cuenta no encontrada', v_n; END IF;
    IF v_cuenta.activa IS FALSE THEN RAISE EXCEPTION 'Línea %: la cuenta % está inactiva', v_n, v_cuenta.codigo; END IF;
    IF v_cuenta.acepta_movimiento IS FALSE THEN
      RAISE EXCEPTION 'Línea %: la cuenta % (%) no acepta movimientos', v_n, v_cuenta.codigo, v_cuenta.nombre;
    END IF;
    IF v_cuenta.pide_tercero IS TRUE AND nullif(v_linea->>'tercero_id', '') IS NULL THEN
      RAISE EXCEPTION 'Línea %: la cuenta % exige tercero', v_n, v_cuenta.codigo;
    END IF;

    IF v_nat = 'debito' THEN v_debito := v_debito + v_valor; ELSE v_credito := v_credito + v_valor; END IF;
  END LOOP;

  IF v_debito <> v_credito THEN
    RAISE EXCEPTION 'Los débitos (%) no cuadran con los créditos (%)',
      to_char(v_debito, 'FM999G999G999G990D00'), to_char(v_credito, 'FM999G999G999G990D00');
  END IF;

  UPDATE public.tipo_comprobantes
     SET consecutivo_actual = consecutivo_actual + 1, updated_at = now()
   WHERE id = (p->>'tipo_comprobante_id')::bigint AND activo
  RETURNING * INTO v_tipo;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tipo de comprobante no encontrado'; END IF;
  v_numero := v_tipo.prefijo || '-' || lpad(v_tipo.consecutivo_actual::text, 4, '0');

  INSERT INTO public.comprobantes (
    tipo_comprobante_id, numero_comprobante, fecha, concepto, origen,
    total_debito, total_credito, creado_por
  ) VALUES (
    v_tipo.id, v_numero,
    -- 'YYYY-MM-DD' = mediodía en Colombia (evita que se muestre el día anterior)
    CASE WHEN coalesce(p->>'fecha', '') ~ '^\d{4}-\d{2}-\d{2}$'
         THEN ((p->>'fecha')::date + time '12:00') AT TIME ZONE 'America/Bogota'
         ELSE coalesce(nullif(p->>'fecha', '')::timestamptz, now()) END,
    left(v_concepto, 1000),
    CASE WHEN p->>'origen' IN ('manual', 'nomina', 'facturacion', 'tesoreria', 'automatico')
         THEN p->>'origen' ELSE 'manual' END,
    v_debito, v_credito, auth.uid()
  ) RETURNING id INTO v_id;

  FOR v_linea IN SELECT value FROM jsonb_array_elements(p_lineas) LOOP
    v_tercero := nullif(v_linea->>'tercero_id', '')::bigint;
    INSERT INTO public.asientos_contables (comprobante_id, cuenta_id, tercero_id, descripcion, naturaleza, valor)
    VALUES (
      v_id, (v_linea->>'cuenta_id')::bigint, v_tercero,
      left(coalesce(nullif(btrim(coalesce(v_linea->>'descripcion', '')), ''), v_concepto), 500),
      v_linea->>'naturaleza',
      round((v_linea->>'valor')::numeric, 2)
    );
  END LOOP;

  RETURN jsonb_build_object('id', v_id, 'numero', v_numero);
END $$;

-- ── Permisos: solo usuarios autenticados (y la RLS exige admin) ──────
REVOKE ALL ON FUNCTION public.saldo_factura(bigint) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.actualizar_estado_factura(bigint) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crear_factura(jsonb, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.registrar_pago_factura(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crear_nota_factura(text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crear_comprobante(jsonb, jsonb) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.hoy_colombia() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.saldo_factura(bigint) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.actualizar_estado_factura(bigint) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crear_factura(jsonb, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.registrar_pago_factura(jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crear_nota_factura(text, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crear_comprobante(jsonb, jsonb) TO authenticated, service_role;
