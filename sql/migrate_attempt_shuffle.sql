-- =====================================================================
--  Migración: opción de mezclar el orden de las respuestas por intento
-- ---------------------------------------------------------------------
--  Añade la columna shuffle a attempt_groups. Por defecto false, para
--  que los intentos existentes mantengan el orden original.
-- ---------------------------------------------------------------------
--  Ejecuta este archivo completo en:
--    Supabase Dashboard > SQL Editor > New query > Run
-- =====================================================================

alter table public.attempt_groups
  add column if not exists shuffle boolean not null default false;
