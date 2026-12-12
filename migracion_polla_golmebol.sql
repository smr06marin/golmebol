-- ═══════════════════════════════════════════════════════════════════════════
-- POLLA GOLMEBOL — pronósticos de marcadores (cuartos, semifinal y final)
-- ═══════════════════════════════════════════════════════════════════════════
-- Solo juegan JUGADORES REGISTRADOS (con sesión iniciada en Golmebol).
-- La configuración (torneo, premio, activa, desde) la pone el administrador principal
-- en Admin › Patrocinadores y se guarda en site_config.portada_inicio.polla.
--
-- Puntos por partido:
--   · Marcador exacto ............................. 6
--   · Acertó que era empate (sin el marcador) ..... 3
--   · Acertó el ganador (sin el marcador) ......... 2
--   · Semifinal y final valen el DOBLE.
-- Se cuenta el marcador del partido (sin penales).
--
-- Seguridad: la tabla NO se puede leer ni escribir directo. Todo pasa por funciones que
-- revisan quién es el jugador, que el partido sea de la polla y que todavía no haya empezado.
-- Se puede correr varias veces sin problema.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.polla_pronosticos (
  id          uuid primary key default gen_random_uuid(),
  match_id    uuid not null references public.matches(id) on delete cascade,
  player_id   uuid not null references public.players(id) on delete cascade,
  goles_home  int  not null check (goles_home between 0 and 30),
  goles_away  int  not null check (goles_away between 0 and 30),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (match_id, player_id)
);
create index if not exists polla_pronosticos_player_idx on public.polla_pronosticos(player_id);
alter table public.polla_pronosticos enable row level security;
revoke all on public.polla_pronosticos from anon, authenticated;

-- ── Configuración activa de la polla ──────────────────────────────────────
create or replace function public.polla_config()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select portada_inicio->'polla' from site_config where id = true), '{}'::jsonb)
$$;

-- ── Partidos que entran en la polla ───────────────────────────────────────
create or replace function public.polla_es_partido(p_fase text, p_torneo uuid, p_fecha timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select (c->>'activa')::boolean is true
     and p_torneo::text = c->>'torneo_id'
     and p_fase in ('cuartos','semifinal','final')
     and (c->>'desde' is null or p_fecha is null or p_fecha >= (c->>'desde')::timestamptz)
  from (select public.polla_config() as c) x
$$;

-- ── Puntos de un pronóstico ───────────────────────────────────────────────
create or replace function public.polla_puntos(ph int, pa int, rh int, ra int, p_fase text)
returns int language sql immutable as $$
  select (case
            when rh is null or ra is null then 0
            when ph = rh and pa = ra then 6
            when rh = ra and ph = pa then 3
            when sign(ph - pa) = sign(rh - ra) then 2
            else 0
          end) * (case when p_fase in ('semifinal','final') then 2 else 1 end)
$$;

-- ── Jugador con sesión iniciada ───────────────────────────────────────────
create or replace function public.polla_mi_jugador()
returns uuid language sql stable security definer set search_path = public as $$
  select p.id from players p where p.user_id = auth.uid() limit 1
$$;

-- ── Guardar (o cambiar) un pronóstico ─────────────────────────────────────
create or replace function public.polla_guardar(p_match uuid, p_home int, p_away int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_player uuid := public.polla_mi_jugador();
  m record;
begin
  if v_player is null then
    return jsonb_build_object('ok', false, 'error', 'Entra con tu cédula para jugar la polla.');
  end if;
  if p_home is null or p_away is null or p_home < 0 or p_away < 0 or p_home > 30 or p_away > 30 then
    return jsonb_build_object('ok', false, 'error', 'Marcador no válido.');
  end if;
  select id, tournament_id, fase, status, played_at into m from matches where id = p_match;
  if m.id is null or not public.polla_es_partido(m.fase, m.tournament_id, m.played_at) then
    return jsonb_build_object('ok', false, 'error', 'Este partido no está en la polla.');
  end if;
  if m.played_at is null then
    return jsonb_build_object('ok', false, 'error', 'Este partido todavía no tiene fecha. Vuelve cuando lo programen.');
  end if;
  if m.status <> 'scheduled' or m.played_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'Este partido ya empezó: no se puede cambiar el pronóstico.');
  end if;
  insert into polla_pronosticos (match_id, player_id, goles_home, goles_away)
  values (p_match, v_player, p_home, p_away)
  on conflict (match_id, player_id) do update
    set goles_home = excluded.goles_home, goles_away = excluded.goles_away, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- ── Partidos de la polla (con el pronóstico del jugador si inició sesión) ─
create or replace function public.polla_partidos()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c jsonb := public.polla_config();
  v_player uuid := public.polla_mi_jugador();
begin
  if (c->>'activa')::boolean is not true or c->>'torneo_id' is null then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id, 'fase', m.fase, 'played_at', m.played_at, 'status', m.status,
      'location', m.location,
      'home_score', case when m.status = 'finished' then m.home_score end,
      'away_score', case when m.status = 'finished' then m.away_score end,
      'cerrado', (m.status <> 'scheduled' or (m.played_at is not null and m.played_at <= now())),
      'home', jsonb_build_object('id', th.id, 'name', th.name, 'logo_url', th.logo_url),
      'away', jsonb_build_object('id', ta.id, 'name', ta.name, 'logo_url', ta.logo_url),
      'mio', (select jsonb_build_object('h', pp.goles_home, 'a', pp.goles_away,
                      'puntos', case when m.status = 'finished'
                                     then public.polla_puntos(pp.goles_home, pp.goles_away, m.home_score, m.away_score, m.fase) end)
              from polla_pronosticos pp where pp.match_id = m.id and pp.player_id = v_player),
      'participantes', (select count(*) from polla_pronosticos pp where pp.match_id = m.id)
    ) order by m.played_at nulls last, m.created_at)
    from matches m
    left join teams th on th.id = m.home_team_id
    left join teams ta on ta.id = m.away_team_id
    where m.tournament_id::text = c->>'torneo_id'
      and m.fase in ('cuartos','semifinal','final')
      and (c->>'desde' is null or m.played_at is null or m.played_at >= (c->>'desde')::timestamptz)
  ), '[]'::jsonb);
end $$;

-- ── Tabla de posiciones de la polla ───────────────────────────────────────
create or replace function public.polla_ranking(p_limite int default 100)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c jsonb := public.polla_config();
  v_player uuid := public.polla_mi_jugador();
begin
  if (c->>'activa')::boolean is not true or c->>'torneo_id' is null then
    return jsonb_build_object('filas', '[]'::jsonb, 'participantes', 0, 'yo', null);
  end if;
  return (
    with base as (
      select pp.player_id,
             sum(case when m.status = 'finished' then public.polla_puntos(pp.goles_home, pp.goles_away, m.home_score, m.away_score, m.fase) else 0 end)::int as puntos,
             count(*) filter (where m.status = 'finished' and pp.goles_home = m.home_score and pp.goles_away = m.away_score)::int as exactos,
             count(*) filter (where m.status = 'finished' and public.polla_puntos(pp.goles_home, pp.goles_away, m.home_score, m.away_score, m.fase) > 0)::int as aciertos,
             count(*)::int as jugados,
             min(pp.created_at) as primero
      from polla_pronosticos pp
      join matches m on m.id = pp.match_id
      where m.tournament_id::text = c->>'torneo_id'
        and m.fase in ('cuartos','semifinal','final')
        and (c->>'desde' is null or m.played_at is null or m.played_at >= (c->>'desde')::timestamptz)
      group by pp.player_id
    ), orden as (
      select b.*, rank() over (order by b.puntos desc, b.exactos desc, b.aciertos desc) as pos,
             row_number() over (order by b.puntos desc, b.exactos desc, b.aciertos desc, b.primero) as rn
      from base b
    )
    select jsonb_build_object(
      'participantes', (select count(*) from orden),
      'filas', coalesce((select jsonb_agg(jsonb_build_object(
                  'pos', o.pos, 'player_id', o.player_id, 'nombre', p.name,
                  'foto', coalesce(p.photo_face_url, p.photo_url),
                  'puntos', o.puntos, 'exactos', o.exactos, 'aciertos', o.aciertos, 'jugados', o.jugados) order by o.rn)
               from orden o join players p on p.id = o.player_id where o.rn <= greatest(1, least(p_limite, 500))), '[]'::jsonb),
      'yo', (select jsonb_build_object('pos', o.pos, 'puntos', o.puntos, 'exactos', o.exactos, 'aciertos', o.aciertos, 'jugados', o.jugados)
             from orden o where o.player_id = v_player)
    )
  );
end $$;

grant execute on function public.polla_guardar(uuid, int, int) to authenticated;
grant execute on function public.polla_partidos() to anon, authenticated;
grant execute on function public.polla_ranking(int) to anon, authenticated;
grant execute on function public.polla_config() to anon, authenticated;
revoke execute on function public.polla_mi_jugador() from anon;
grant execute on function public.polla_mi_jugador() to authenticated;

-- Comprobación: debe devolver la configuración (vacía hasta que la actives en el admin)
select public.polla_config() as config_polla;
