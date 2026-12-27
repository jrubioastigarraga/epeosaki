-- =====================================================================
--  Migración: batería de Nutrición Humana y Dietética (diet)
--  (preguntas diet-1 ... diet-500)
-- ---------------------------------------------------------------------
--  Ejecuta este archivo completo en:
--    Supabase Dashboard > SQL Editor > New query > Run
--
--  Es idempotente: puedes volver a ejecutarlo sin perder datos.
-- =====================================================================

alter table public.attempt_groups drop constraint if exists attempt_groups_battery_check;
alter table public.attempt_groups
  add constraint attempt_groups_battery_check
  check (battery in ('comun', 'fem', 'mi', 'end', 'diet'));

alter table public.confirmations drop constraint if exists confirmations_question_uid_check;
alter table public.confirmations
  add constraint confirmations_question_uid_check
  check (question_uid ~ '^(comun|fem|mi|end|diet)-[0-9]{1,3}$');

alter table public.attempts drop constraint if exists attempts_question_uid_check;
alter table public.attempts
  add constraint attempts_question_uid_check
  check (question_uid ~ '^(comun|fem|mi|end|diet)-[0-9]{1,3}$');

alter table if exists public.question_overrides
  drop constraint if exists question_overrides_question_uid_check;
alter table if exists public.question_overrides
  add constraint question_overrides_question_uid_check
  check (question_uid ~ '^(comun|fem|mi|end|diet)-[0-9]{1,3}$');

-- Bloques que puede elegir cada usuario.
alter table public.profiles drop constraint if exists profiles_blocks_check;
alter table public.profiles
  add constraint profiles_blocks_check
  check (blocks <@ array['comun', 'fem', 'mi', 'end', 'diet']::text[]);

-- Metadatos de baterías: permitir la batería nueva.
alter table if exists public.batteries drop constraint if exists batteries_id_check;
alter table if exists public.batteries
  add constraint batteries_id_check
  check (id in ('comun', 'fem', 'mi', 'end', 'diet'));

-- Preguntas de la batería nueva.
alter table if exists public.questions drop constraint if exists questions_uid_check;
alter table if exists public.questions
  add constraint questions_uid_check
  check (uid ~ '^(comun|fem|mi|end|diet)-[0-9]{1,3}$');

-- Perfil automático al registrarse: permitir el bloque diet.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_blocks text[];
begin
  v_blocks := array(
    select distinct b
    from jsonb_array_elements_text(coalesce(new.raw_user_meta_data -> 'blocks', '[]'::jsonb)) as t(b)
    where b in ('comun', 'fem', 'mi', 'end', 'diet')
    order by b
  );

  insert into public.profiles (id, email, display_name, role, blocks)
  values (
    new.id,
    new.email,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'display_name', ''),
      split_part(coalesce(new.email, ''), '@', 1)
    ),
    'user',
    coalesce(v_blocks, '{}'::text[])
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

create or replace function public.set_my_blocks(p_blocks text[])
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_blocks text[];
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  v_blocks := array(
    select distinct b
    from unnest(coalesce(p_blocks, '{}'::text[])) as t(b)
    where b in ('comun', 'fem', 'mi', 'end', 'diet')
    order by b
  );

  update public.profiles
     set blocks = v_blocks
   where id = auth.uid();

  return v_blocks;
end;
$$;

revoke all on function public.set_my_blocks(text[]) from public;
grant execute on function public.set_my_blocks(text[]) to authenticated;

-- Notas por pregunta: aceptar también question_uid con la batería nueva.
alter table if exists public.question_notes drop constraint if exists question_notes_question_uid_check;
alter table if exists public.question_notes
  add constraint question_notes_question_uid_check
  check (question_uid ~ '^(comun|fem|mi|end|diet)-[0-9]{1,3}$');
