-- ============================================
-- MIGRACIÓN 02: LECTURA DE DATOS SENSIBLES SOLO PARA ADMIN
-- Ejecutar en el SQL Editor de Supabase DESPUÉS de 01_seguridad_hardening.sql.
-- Idempotente: puede re-ejecutarse sin efectos adversos.
--
-- Antes: cualquier usuario autenticado podía leer nómina, contabilidad,
-- facturación y terceros (SELECT USING (true)).
-- Ahora: solo usuarios con rol 'admin' (es_admin()).
--
-- Los catálogos (plan_cuentas, tipo_comprobantes, tipo_novedades,
-- tipo_documentos_factura) siguen legibles: no contienen datos sensibles.
-- Se conservan los nombres de política para que los scripts de esquema
-- (nomina_schema.sql, etc.) sigan reemplazando la misma política.
-- ============================================

-- ── Nómina ──────────────────────────────────
DROP POLICY IF EXISTS "Novedades nomina read all" ON novedades_nomina;
CREATE POLICY "Novedades nomina read all" ON novedades_nomina FOR SELECT TO authenticated USING (es_admin());

DROP POLICY IF EXISTS "Periodos nomina read all" ON periodos_nomina;
CREATE POLICY "Periodos nomina read all" ON periodos_nomina FOR SELECT TO authenticated USING (es_admin());

DROP POLICY IF EXISTS "Nominas read all" ON nominas;
CREATE POLICY "Nominas read all" ON nominas FOR SELECT TO authenticated USING (es_admin());

DROP POLICY IF EXISTS "Detalle nomina read all" ON detalle_nomina;
CREATE POLICY "Detalle nomina read all" ON detalle_nomina FOR SELECT TO authenticated USING (es_admin());

DROP POLICY IF EXISTS "Prestaciones read all" ON liquidacion_prestaciones;
CREATE POLICY "Prestaciones read all" ON liquidacion_prestaciones FOR SELECT TO authenticated USING (es_admin());

-- ── Contabilidad ────────────────────────────
DROP POLICY IF EXISTS "Comprobantes read all" ON comprobantes;
CREATE POLICY "Comprobantes read all" ON comprobantes FOR SELECT TO authenticated USING (es_admin());

DROP POLICY IF EXISTS "Asientos read all" ON asientos_contables;
CREATE POLICY "Asientos read all" ON asientos_contables FOR SELECT TO authenticated USING (es_admin());

-- ── Facturación y terceros ──────────────────
DROP POLICY IF EXISTS "Terceros read all" ON terceros;
CREATE POLICY "Terceros read all" ON terceros FOR SELECT TO authenticated USING (es_admin());

DROP POLICY IF EXISTS "Facturas read all" ON facturas;
CREATE POLICY "Facturas read all" ON facturas FOR SELECT TO authenticated USING (es_admin());

DROP POLICY IF EXISTS "Items factura read all" ON items_factura;
CREATE POLICY "Items factura read all" ON items_factura FOR SELECT TO authenticated USING (es_admin());

DROP POLICY IF EXISTS "Recibos caja read all" ON recibos_caja;
CREATE POLICY "Recibos caja read all" ON recibos_caja FOR SELECT TO authenticated USING (es_admin());

DROP POLICY IF EXISTS "Notas credito read all" ON notas_credito;
CREATE POLICY "Notas credito read all" ON notas_credito FOR SELECT TO authenticated USING (es_admin());

DROP POLICY IF EXISTS "Notas debito read all" ON notas_debito;
CREATE POLICY "Notas debito read all" ON notas_debito FOR SELECT TO authenticated USING (es_admin());

-- ============================================
-- VERIFICACIÓN (ejecutar aparte y revisar el resultado)
-- ============================================

-- 1) Ninguna de estas tablas debe tener SELECT con USING (true):
-- SELECT tablename, policyname, qual
-- FROM pg_policies
-- WHERE schemaname = 'public' AND cmd = 'SELECT'
--   AND tablename IN ('novedades_nomina','periodos_nomina','nominas','detalle_nomina',
--     'liquidacion_prestaciones','comprobantes','asientos_contables','terceros','facturas',
--     'items_factura','recibos_caja','notas_credito','notas_debito')
-- ORDER BY tablename;

-- 2) Revisar las cuentas existentes: borra las que no reconozcas
--    (Authentication → Users en el dashboard).
-- SELECT u.email, u.created_at, u.last_sign_in_at, p.rol
-- FROM auth.users u
-- LEFT JOIN public.perfiles p ON p.user_id = u.id
-- ORDER BY u.created_at DESC;
