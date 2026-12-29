-- ============================================================
-- APODO DE LOS JUGADORES
-- Cómo ejecutar: Supabase → SQL Editor → pegar todo → RUN
-- Es seguro correrlo más de una vez. CORRERLO ANTES de subir el código.
--
-- Qué hace:
--  1. Agrega la columna `apodo` a players (máximo 20 letras).
--  2. Cada jugador lo pone o lo quita desde SU panel (función guardar_mi_apodo:
--     solo puede cambiar el suyo).
--  3. En todo lo público (goleadores, plantillas, flyers, rankings, transmisiones)
--     el jugador sale como:  Primer nombre "Apodo"   →   Daniel "El Toro"
--     Si no tiene apodo, sale su nombre como siempre.
--  4. Su perfil público sigue mostrando el nombre completo (columna nombre_completo).
--  La planilla del árbitro y el panel del organizador siguen con el nombre completo.
-- ============================================================

begin;

alter table public.players add column if not exists apodo text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'players_apodo_largo') then
    alter table public.players add constraint players_apodo_largo
      check (apodo is null or char_length(apodo) between 2 and 20);
  end if;
end $$;

-- Primer nombre + "apodo"  (DANIEL EDUARDO SOLANO + El Toro → Daniel "El Toro")
create or replace function public.nombre_publico(p_nombre text, p_apodo text)
returns text
language sql
immutable
as $$
  select case
    when nullif(btrim(coalesce(p_apodo, '')), '') is null then p_nombre
    else initcap((regexp_split_to_array(btrim(coalesce(p_nombre, '')), '\s+'))[1]) || ' "' || btrim(p_apodo) || '"'
  end
$$;
grant execute on function public.nombre_publico(text, text) to anon, authenticated;

-- El jugador cambia SOLO su propio apodo. Vacío = quitarlo.
create or replace function public.guardar_mi_apodo(p_apodo text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v text := btrim(regexp_replace(translate(coalesce(p_apodo, ''), '"“”«»''', ''), '\s+', ' ', 'g'));
  n int;
begin
  if auth.uid() is null then raise exception 'Tienes que iniciar sesión'; end if;
  if v = '' then v := null; end if;
  if v is not null and char_length(v) < 2 then raise exception 'El apodo debe tener mínimo 2 letras'; end if;
  if v is not null and char_length(v) > 20 then raise exception 'El apodo puede tener máximo 20 letras'; end if;
  update public.players set apodo = v where user_id = auth.uid();
  get diagnostics n = row_count;
  if n = 0 then raise exception 'No encontramos tu ficha de jugador'; end if;
  return v;
end $$;
revoke all on function public.guardar_mi_apodo(text) from public, anon;
grant execute on function public.guardar_mi_apodo(text) to authenticated;

-- Vista pública: `name` ya sale con el apodo; nombre_completo para el perfil.
drop view if exists public.players_publico;
create view public.players_publico as
select
  id,
  public.nombre_publico(name, apodo) as name,
  photo_url,
  photo_face_url,
  city,
  genero,
  posicion,
  posicion_futbol5,
  posicion_futbol7,
  posicion_futbol11,
  goles_escuela,
  asistencias_escuela,
  amarillas_escuela,
  rojas_escuela,
  partidos_escuela,
  mvp_escuela,
  es_elite,
  es_profesional,
  es_exprofesional,
  es_mayor_35,
  etiqueta_personalizada,
  name as nombre_completo,
  apodo
from public.players;
revoke all on public.players_publico from public;
grant select on public.players_publico to anon, authenticated;

-- Tabla de goleadores con el apodo
do $$
begin
  if exists (select 1 from pg_views where schemaname = 'public' and viewname = 'goleadores_por_torneo_base') then
    execute 'drop view if exists public.goleadores_por_torneo';
    execute $v$
      create view public.goleadores_por_torneo as
      select b.tournament_id, b.player_id,
             coalesce(public.nombre_publico(p.name, p.apodo), b.player_name) as player_name,
             b.photo_url, b.team_id, b.team_name, b.team_logo,
             b.total_goals + coalesce(a.goles, 0) as total_goals,
             b.total_own_goals, b.total_yellow, b.total_blue, b.total_red, b.partidos_jugados
      from public.goleadores_por_torneo_base b
      left join public.players p on p.id = b.player_id
      left join (select tournament_id, player_id, sum(goles)::int as goles from public.goles_ajustes group by 1, 2) a
        on a.tournament_id = b.tournament_id and a.player_id = b.player_id
    $v$;
    execute 'grant select on public.goleadores_por_torneo to anon, authenticated';
  else
    raise notice 'No existe goleadores_por_torneo_base: la tabla de goleadores queda con el nombre completo';
  end if;
end $$;

-- Ranking de jugadores (tarjeta) con el apodo
create or replace function public.ranking_jugadores_stats()
returns table (
  player_id text, nombre text, foto text, pos5 text, pos7 text, pos11 text,
  pj integer, goles integer, recibidos integer, goles_arq integer, pg integer, pe integer, pp integer
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id::text,
    public.nombre_publico(p.name, p.apodo)::text,
    coalesce(p.photo_face_url, p.photo_url)::text,
    p.posicion_futbol5::text,
    p.posicion_futbol7::text,
    p.posicion_futbol11::text,
    count(*)::int,
    coalesce(sum(s.goals_scored), 0)::int,
    coalesce(sum(s.goals_conceded), 0)::int,
    coalesce(sum(case when s.fue_arquero then s.goals_scored else 0 end), 0)::int,
    (count(*) filter (where s.team_result = 'win'))::int,
    (count(*) filter (where s.team_result = 'draw'))::int,
    (count(*) filter (where s.team_result = 'loss'))::int
  from public.player_match_stats s
  join public.players p on p.id = s.player_id
  group by p.id, p.name, p.apodo, p.photo_face_url, p.photo_url, p.posicion_futbol5, p.posicion_futbol7, p.posicion_futbol11
$$;
revoke all on function public.ranking_jugadores_stats() from public, anon;
grant execute on function public.ranking_jugadores_stats() to authenticated;

commit;

-- Revisión (opcional): debe salir  Daniel "El Toro"
-- select public.nombre_publico('DANIEL EDUARDO SOLANO', 'El Toro');
