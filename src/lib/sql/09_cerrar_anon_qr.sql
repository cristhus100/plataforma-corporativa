-- ============================================================
-- 09 — Cerrar los últimos accesos públicos y overrides "true"
-- Los QR (checklist, horómetro, vehículo) ya leen/escriben por server
-- actions con service_role, así que anon no necesita nada.
-- Las políticas "true" para authenticated anulaban las de es_admin()
-- (las permisivas se combinan con OR). Cada operación conserva su
-- política equivalente con es_admin().
-- ============================================================

-- Accesos anónimos que usaba el QR de cambio de aceite
DROP POLICY IF EXISTS anon_leer_maquinaria       ON public.maquinaria;
DROP POLICY IF EXISTS anon_actualizar_horometro  ON public.maquinaria;
DROP POLICY IF EXISTS anon_insertar_registros    ON public.registros_horometro;
DROP POLICY IF EXISTS anon_ver_registros         ON public.registros_horometro;

-- Overrides "true" (cualquier usuario autenticado)
DROP POLICY IF EXISTS all_insert_config                  ON public.configuracion_alertas;
DROP POLICY IF EXISTS usuarios_pueden_insertar_config    ON public.configuracion_alertas;
DROP POLICY IF EXISTS all_update_config                  ON public.configuracion_alertas;
DROP POLICY IF EXISTS usuarios_pueden_actualizar_config  ON public.configuracion_alertas;
DROP POLICY IF EXISTS all_insert_registros_vehiculos     ON public.registros_vehiculos;
DROP POLICY IF EXISTS all_insert_vehiculos               ON public.vehiculos;
DROP POLICY IF EXISTS all_update_vehiculos               ON public.vehiculos;
DROP POLICY IF EXISTS all_delete_vehiculos               ON public.vehiculos;
DROP POLICY IF EXISTS all_insert_mantenimientos           ON public.mantenimientos;
DROP POLICY IF EXISTS all_insert_mantenimientos_vehiculos ON public.mantenimientos_vehiculos;
DROP POLICY IF EXISTS all_insert_documentos_vehiculos     ON public.documentos_vehiculos;
DROP POLICY IF EXISTS all_delete_documentos_vehiculos     ON public.documentos_vehiculos;
DROP POLICY IF EXISTS all_insert_documentos_maquinaria    ON public.documentos_maquinaria;
DROP POLICY IF EXISTS all_delete_documentos_maquinaria    ON public.documentos_maquinaria;
DROP POLICY IF EXISTS all_insert_fotos_maquinaria         ON public.fotos_maquinaria;
DROP POLICY IF EXISTS all_delete_fotos_maquinaria         ON public.fotos_maquinaria;
DROP POLICY IF EXISTS all_insert_alertas_suprimidas       ON public.alertas_suprimidas;
DROP POLICY IF EXISTS all_delete_alertas_suprimidas       ON public.alertas_suprimidas;

-- Se mantiene a propósito: storage "Lectura pública fotos maquinaria"
-- (las fotos se muestran con URL pública y no son información sensible).
