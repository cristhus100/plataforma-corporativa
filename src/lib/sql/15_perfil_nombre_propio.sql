-- =====================================================================
-- 15 · Cada usuario puede cambiar SOLO su nombre visible (Fase 5)
-- perfiles solo tiene UPDATE para admin. Una política "update own" dejaría
-- al usuario cambiarse también el rol, así que se usa una función que
-- únicamente toca nombre_mostrar de la fila de auth.uid().
-- =====================================================================
CREATE OR REPLACE FUNCTION public.actualizar_mi_nombre(p_nombre text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_nombre text := btrim(coalesce(p_nombre, ''));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión' USING ERRCODE = '42501';
  END IF;
  IF length(v_nombre) < 2 OR length(v_nombre) > 80 THEN
    RAISE EXCEPTION 'El nombre debe tener entre 2 y 80 caracteres';
  END IF;

  UPDATE public.perfiles SET nombre_mostrar = v_nombre WHERE user_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró tu perfil'; END IF;
  RETURN v_nombre;
END $$;

REVOKE ALL ON FUNCTION public.actualizar_mi_nombre(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.actualizar_mi_nombre(text) TO authenticated, service_role;
