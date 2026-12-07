-- ============================================================
-- 07 — Restaurar permisos estándar de service_role
-- En producción service_role (clave secreta, solo servidor) no tenía
-- SELECT/INSERT/UPDATE/DELETE en ninguna tabla de public: los QR por
-- server action fallaban con "permission denied for table maquinaria".
-- Se restauran los GRANT por defecto de Supabase. No cambia datos ni RLS;
-- anon/authenticated siguen controlados por las políticas RLS.
-- ============================================================

GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

-- Tablas/secuencias que se creen en el futuro
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO service_role;
