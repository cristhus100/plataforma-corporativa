-- =====================================================================
-- 14 · Límite de intentos global (Fase 5)
-- El limitador en memoria se reinicia en cada instancia serverless de
-- Vercel: el límite real era (instancias × max). Este contador vive en
-- Postgres y es el mismo para todas las instancias.
-- La clave llega ya cifrada (SHA-256 de "accion:ip"): no se guardan IPs.
-- Solo service_role puede usarlo (lo llama el servidor de Next).
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.limites_intentos (
  clave      text PRIMARY KEY,
  intentos   integer NOT NULL DEFAULT 0,
  expira_en  timestamptz NOT NULL
);
ALTER TABLE public.limites_intentos ENABLE ROW LEVEL SECURITY;
-- Sin políticas: authenticated/anon no ven ni escriben nada.
REVOKE ALL ON public.limites_intentos FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.limites_intentos TO service_role;

CREATE INDEX IF NOT EXISTS limites_intentos_expira_idx ON public.limites_intentos (expira_en);

-- Registra un intento y devuelve true si se superó el límite.
CREATE OR REPLACE FUNCTION public.consumir_limite(p_clave text, p_max integer, p_ventana_seg integer)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_intentos integer;
BEGIN
  IF p_clave IS NULL OR length(p_clave) > 128 OR p_max < 1 OR p_ventana_seg < 1 OR p_ventana_seg > 86400 THEN
    RAISE EXCEPTION 'Parámetros de límite inválidos';
  END IF;

  INSERT INTO public.limites_intentos AS l (clave, intentos, expira_en)
  VALUES (p_clave, 1, now() + make_interval(secs => p_ventana_seg))
  ON CONFLICT (clave) DO UPDATE
    SET intentos  = CASE WHEN l.expira_en < now() THEN 1 ELSE l.intentos + 1 END,
        expira_en = CASE WHEN l.expira_en < now() THEN now() + make_interval(secs => p_ventana_seg) ELSE l.expira_en END
  RETURNING intentos INTO v_intentos;

  -- Limpieza ocasional de claves vencidas (≈1 de cada 50 llamadas)
  IF random() < 0.02 THEN
    DELETE FROM public.limites_intentos WHERE expira_en < now() - interval '1 hour';
  END IF;

  RETURN v_intentos > p_max;
END $$;

CREATE OR REPLACE FUNCTION public.reiniciar_limite(p_clave text)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  DELETE FROM public.limites_intentos WHERE clave = p_clave;
$$;

REVOKE ALL ON FUNCTION public.consumir_limite(text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reiniciar_limite(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consumir_limite(text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.reiniciar_limite(text) TO service_role;
