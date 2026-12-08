-- =====================================================================
-- 13 · Editar factura en una transacción (Fase 4)
-- Antes la pantalla de edición, desde el navegador: actualizaba totales,
-- BORRABA todos los ítems y los volvía a insertar (si fallaba el último
-- paso la factura quedaba sin ítems), perdía los descuentos y permitía
-- editar facturas pagadas.
-- Ahora: guardar_items_factura() (fórmula única, usada al crear y al
-- editar) y actualizar_factura() que solo permite editar facturas
-- pendientes sin pagos ni notas.
-- =====================================================================

-- Reemplaza los ítems de una factura y recalcula sus totales.
CREATE OR REPLACE FUNCTION public.guardar_items_factura(p_factura_id bigint, p_items jsonb)
RETURNS numeric LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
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

  DELETE FROM public.items_factura WHERE factura_id = p_factura_id;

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
      p_factura_id, nullif(btrim(coalesce(v_item->>'codigo_item', '')), ''), left(v_desc_txt, 500), v_cant,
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
         iva = v_iva, total = v_subtotal - v_descuento + v_iva, updated_at = now()
   WHERE id = p_factura_id;

  RETURN v_subtotal - v_descuento + v_iva;
END $$;

-- crear_factura ahora usa guardar_items_factura (misma fórmula al editar)
CREATE OR REPLACE FUNCTION public.crear_factura(p_factura jsonb, p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_tipo    public.tipo_documentos_factura%ROWTYPE;
  v_tercero public.terceros%ROWTYPE;
  v_consec  integer;
  v_numero  text;
  v_id      bigint;
  v_total   numeric;
  v_emision date;
  v_venc    date;
BEGIN
  IF NOT public.es_admin() THEN
    RAISE EXCEPTION 'Se requiere rol de administrador' USING ERRCODE = '42501';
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

  v_total := public.guardar_items_factura(v_id, p_items);

  RETURN jsonb_build_object('id', v_id, 'numero', v_numero, 'total', v_total);
END $$;

-- Editar factura: solo pendientes, sin pagos ni notas. El tipo de
-- documento y el número NO cambian.
CREATE OR REPLACE FUNCTION public.actualizar_factura(p_factura_id bigint, p_factura jsonb, p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_factura public.facturas%ROWTYPE;
  v_tercero public.terceros%ROWTYPE;
  v_emision date;
  v_venc    date;
  v_total   numeric;
BEGIN
  IF NOT public.es_admin() THEN
    RAISE EXCEPTION 'Se requiere rol de administrador' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_factura FROM public.facturas WHERE id = p_factura_id AND activo FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Factura no encontrada'; END IF;
  IF v_factura.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'Solo se pueden editar facturas pendientes (esta está %)', v_factura.estado;
  END IF;
  IF EXISTS (SELECT 1 FROM public.recibos_caja WHERE factura_id = p_factura_id AND activo)
     OR EXISTS (SELECT 1 FROM public.notas_credito WHERE factura_id = p_factura_id AND activo AND estado <> 'anulada')
     OR EXISTS (SELECT 1 FROM public.notas_debito WHERE factura_id = p_factura_id AND activo AND estado <> 'anulada') THEN
    RAISE EXCEPTION 'La factura ya tiene pagos o notas: corríjala con una nota crédito o débito';
  END IF;

  SELECT * INTO v_tercero FROM public.terceros
   WHERE id = (p_factura->>'tercero_id')::bigint AND activo;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cliente no encontrado o inactivo'; END IF;

  v_emision := coalesce(nullif(p_factura->>'fecha_emision', '')::date, v_factura.fecha_emision);
  v_venc := coalesce(nullif(p_factura->>'fecha_vencimiento', '')::date,
                     v_emision + coalesce(v_tercero.plazo_credito_dias, 30));
  IF v_venc < v_emision THEN
    RAISE EXCEPTION 'La fecha de vencimiento no puede ser anterior a la de emisión';
  END IF;

  UPDATE public.facturas
     SET tercero_id = v_tercero.id,
         fecha_emision = v_emision,
         fecha_vencimiento = v_venc,
         notas = nullif(p_factura->>'notas', ''),
         orden_servicio = nullif(p_factura->>'orden_servicio', ''),
         updated_at = now()
   WHERE id = p_factura_id;

  v_total := public.guardar_items_factura(p_factura_id, p_items);
  RETURN jsonb_build_object('id', p_factura_id, 'total', v_total);
END $$;

REVOKE ALL ON FUNCTION public.guardar_items_factura(bigint, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.actualizar_factura(bigint, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guardar_items_factura(bigint, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.actualizar_factura(bigint, jsonb, jsonb) TO authenticated, service_role;
