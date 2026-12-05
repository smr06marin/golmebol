-- ── EL ÁRBITRO LÍDER PUEDE CREAR ÁRBITROS NUEVOS ───────────────────────────────────────────────────
-- PROBLEMA: en /arbitro/lider, al crear un árbitro con una cédula que no existía, la base de datos respondía
-- "new row violates row-level security policy for table players": las reglas de la tabla players no dejan
-- que un árbitro líder cree personas (está bien que no pueda crear o cambiar cualquier ficha).
--
-- SOLUCIÓN: funciones que SOLO puede usar un árbitro líder (players.es_arbitro_lider) y que SOLO hacen esto:
--   · lider_crear_arbitro       → crea la persona como árbitro (si la cédula no existe todavía)
--   · lider_habilitar_arbitro   → a una persona que ya existe en Golmebol le activa el rol de árbitro
--   · lider_foto_arbitro        → le pone la foto a un árbitro
-- Las reglas de la tabla players no cambian.
--
-- Correr UNA vez en Supabase → SQL Editor (se puede volver a correr sin problema).

create or replace function public.es_arbitro_lider_actual()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from players p where p.user_id = auth.uid() and p.es_arbitro_lider is true)
$$;

create or replace function public.lider_crear_arbitro(p_nombre text, p_cedula text, p_telefono text, p_ciudad text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nombre text := regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
  v_cedula text := regexp_replace(coalesce(p_cedula, ''), '\D', '', 'g');
  v_fila   players%rowtype;
begin
  if not es_arbitro_lider_actual() then
    raise exception 'Solo el árbitro líder puede crear árbitros';
  end if;
  if char_length(v_nombre) < 3 then
    raise exception 'Escribe el nombre completo del árbitro';
  end if;
  if char_length(v_cedula) < 5 or char_length(v_cedula) > 12 then
    raise exception 'La cédula no es válida';
  end if;
  if exists (select 1 from players where numero_cedula = v_cedula) then
    raise exception 'Ya hay una persona registrada con la cédula %', v_cedula;
  end if;
  insert into players (name, numero_cedula, telefono, city, rol, es_arbitro, activo_membresia, fecha_vencimiento, primer_ingreso)
  values (v_nombre, v_cedula, nullif(trim(coalesce(p_telefono, '')), ''), nullif(trim(coalesce(p_ciudad, '')), ''),
          'arbitro', true, true, null, false)
  returning * into v_fila;
  return to_jsonb(v_fila);
end;
$$;

create or replace function public.lider_habilitar_arbitro(p_player_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fila players%rowtype;
begin
  if not es_arbitro_lider_actual() then
    raise exception 'Solo el árbitro líder puede habilitar árbitros';
  end if;
  update players set es_arbitro = true, activo_membresia = true, fecha_vencimiento = null
   where id = p_player_id
  returning * into v_fila;
  if not found then raise exception 'No se encontró esa persona'; end if;
  return to_jsonb(v_fila);
end;
$$;

create or replace function public.lider_foto_arbitro(p_player_id uuid, p_photo_url text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not es_arbitro_lider_actual() then
    raise exception 'Solo el árbitro líder puede cambiar la foto';
  end if;
  update players set photo_url = p_photo_url
   where id = p_player_id and (es_arbitro is true or rol = 'arbitro');
end;
$$;

revoke all on function public.es_arbitro_lider_actual() from public;
revoke all on function public.lider_crear_arbitro(text, text, text, text) from public;
revoke all on function public.lider_habilitar_arbitro(uuid) from public;
revoke all on function public.lider_foto_arbitro(uuid, text) from public;
grant execute on function public.es_arbitro_lider_actual() to authenticated;
grant execute on function public.lider_crear_arbitro(text, text, text, text) to authenticated;
grant execute on function public.lider_habilitar_arbitro(uuid) to authenticated;
grant execute on function public.lider_foto_arbitro(uuid, text) to authenticated;
