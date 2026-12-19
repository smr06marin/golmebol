-- ═══════════════════════════════════════════════════════════════════════════
-- POLLA GOLMEBOL — PARTIDO CON RIVAL POR DEFINIR
-- (Semifinal 2 del Club de los Amigos: MARMESAS vs el que PIERDA
--  El Combo del Diablo vs La Maravilla)
-- ═══════════════════════════════════════════════════════════════════════════
-- El rival de Marmesas sale SOLO del pronóstico del primer partido:
--   · El que el jugador pone perdiendo en El Combo vs La Maravilla es el rival de Marmesas.
--   · Si pone EMPATE, escoge quién gana los penales (el otro es el rival).
-- Luego pone el marcador Marmesas vs ese rival.
-- Puntos:
--   · Acertar el rival ............ 3 × 2 (semifinal) = 6
--   · Marcador (visto desde Marmesas, aunque falle el rival):
--       exacto 6 · empate 3 · ganador 2, todo × 2 (semifinal)
-- Se cierra cuando empieza el primer partido de la semifinal.
-- Además: en TODOS los partidos de la polla, si el jugador pone empate escoge quién gana los penales.
-- Cuando el organizador cree el partido real (Marmesas vs el perdedor) los puntos se calculan solos
-- con ese partido. Ese partido NO sale aparte en la polla (para que no se cuente dos veces).
--
-- Necesita migracion_polla_golmebol.sql. Se puede correr varias veces sin problema.
-- ═══════════════════════════════════════════════════════════════════════════

-- Quién gana los penales cuando el jugador pronostica empate
alter table public.polla_pronosticos add column if not exists penales_ganador uuid references public.teams(id) on delete set null;

create table if not exists public.polla_especial_pron (
  id           uuid primary key default gen_random_uuid(),
  previo_id    uuid not null references public.matches(id) on delete cascade,
  player_id    uuid not null references public.players(id) on delete cascade,
  goles_fijo   int  not null check (goles_fijo  between 0 and 30),
  goles_rival  int  not null check (goles_rival between 0 and 30),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (previo_id, player_id)
);
create index if not exists polla_especial_pron_player_idx on public.polla_especial_pron(player_id);
alter table public.polla_especial_pron enable row level security;
revoke all on public.polla_especial_pron from anon, authenticated;
-- (versión anterior de este archivo: el rival se escogía aparte; ahora sale del primer partido)
alter table public.polla_especial_pron drop column if exists rival_id;

-- ── El que pierde según un pronóstico (si es empate, pierde el que NO gana los penales) ──
create or replace function public.polla_perdedor(h int, a int, pen uuid, home uuid, away uuid)
returns uuid language sql immutable as $$
  select case when h is null or a is null then null
              when h > a then away
              when a > h then home
              when pen = home then away
              when pen = away then home
         end
$$;

-- ── Configuración del partido por definir (site_config.portada_inicio.polla.especial) ──
create or replace function public.polla_especial_cfg()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when (c->>'activa')::boolean is true
               and (c->'especial'->>'activa')::boolean is true
               and c->'especial'->>'previo_id' is not null
               and c->'especial'->>'fijo_id' is not null
              then (c->'especial') || jsonb_build_object('torneo_id', c->>'torneo_id')
         end
  from (select public.polla_config() as c) x
$$;

-- ── El partido real, cuando el organizador lo crea: semifinal del torneo con el equipo que espera ──
create or replace function public.polla_especial_real()
returns uuid language sql stable security definer set search_path = public as $$
  select m.id
  from matches m, (select public.polla_especial_cfg() as e) x
  where x.e is not null
    and m.tournament_id::text = x.e->>'torneo_id'
    and m.fase = coalesce(x.e->>'fase', 'semifinal')
    and m.id::text <> x.e->>'previo_id'
    and (m.home_team_id::text = x.e->>'fijo_id' or m.away_team_id::text = x.e->>'fijo_id')
  order by m.created_at desc
  limit 1
$$;

-- ── Puntos de cada jugador en el partido por definir ──
create or replace function public.polla_especial_filas()
returns table (player_id uuid, pts_rival int, pts_marcador int, exacto boolean, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  with e as (select public.polla_especial_cfg() as c),
  r as (
    select m.id, m.status,
           case when m.home_team_id::text = (select c->>'fijo_id' from e) then m.away_team_id else m.home_team_id end as rival_real,
           case when m.home_team_id::text = (select c->>'fijo_id' from e) then m.home_score  else m.away_score  end as gf_real,
           case when m.home_team_id::text = (select c->>'fijo_id' from e) then m.away_score  else m.home_score  end as gr_real
    from matches m
    where m.id = public.polla_especial_real()
  )
  select pp.player_id,
         (case when r.id is not null and r.rival_real is not null
                    and public.polla_perdedor(pr.goles_home, pr.goles_away, pr.penales_ganador, pv.home_team_id, pv.away_team_id) = r.rival_real
               then coalesce((e.c->>'puntos_rival')::int, 3)
                    * (case when coalesce(e.c->>'fase', 'semifinal') in ('semifinal', 'final') then 2 else 1 end)
               else 0 end)::int,
         (case when r.status = 'finished'
               then public.polla_puntos(pp.goles_fijo, pp.goles_rival, r.gf_real, r.gr_real, coalesce(e.c->>'fase', 'semifinal'))
               else 0 end)::int,
         coalesce(r.status = 'finished' and pp.goles_fijo = r.gf_real and pp.goles_rival = r.gr_real, false),
         pp.created_at
  from polla_especial_pron pp
  cross join e
  join matches pv on pv.id = pp.previo_id
  left join polla_pronosticos pr on pr.match_id = pv.id and pr.player_id = pp.player_id
  left join r on true
  where e.c is not null
    and pp.previo_id::text = e.c->>'previo_id'
$$;

-- ── Guardar (o cambiar) el marcador del partido por definir ──
drop function if exists public.polla_especial_guardar(uuid, int, int);
create or replace function public.polla_especial_guardar(p_fijo int, p_rival_goles int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_player uuid := public.polla_mi_jugador();
  e jsonb := public.polla_especial_cfg();
  pv record;
  pr record;
  v_cierra timestamptz;
begin
  if v_player is null then
    return jsonb_build_object('ok', false, 'error', 'Entra con tu cédula para jugar la polla.');
  end if;
  if e is null then
    return jsonb_build_object('ok', false, 'error', 'Este partido no está en la polla.');
  end if;
  if p_fijo is null or p_rival_goles is null or p_fijo < 0 or p_rival_goles < 0 or p_fijo > 30 or p_rival_goles > 30 then
    return jsonb_build_object('ok', false, 'error', 'Marcador no válido.');
  end if;
  select id, home_team_id, away_team_id, status, played_at into pv from matches where id::text = e->>'previo_id';
  if pv.id is null then
    return jsonb_build_object('ok', false, 'error', 'Este partido no está en la polla.');
  end if;
  v_cierra := coalesce(pv.played_at, (e->>'played_at')::timestamptz);
  if pv.status <> 'scheduled' or (v_cierra is not null and v_cierra <= now()) or public.polla_especial_real() is not null then
    return jsonb_build_object('ok', false, 'error', 'Ya se cerró: el primer partido de la semifinal ya empezó.');
  end if;
  select goles_home, goles_away, penales_ganador into pr from polla_pronosticos where match_id = pv.id and player_id = v_player;
  if public.polla_perdedor(pr.goles_home, pr.goles_away, pr.penales_ganador, pv.home_team_id, pv.away_team_id) is null then
    return jsonb_build_object('ok', false, 'error', 'Primero guarda tu marcador del primer partido (arriba). Si pusiste empate, escoge quién gana los penales.');
  end if;
  insert into polla_especial_pron (previo_id, player_id, goles_fijo, goles_rival)
  values (pv.id, v_player, p_fijo, p_rival_goles)
  on conflict (previo_id, player_id) do update
    set goles_fijo = excluded.goles_fijo, goles_rival = excluded.goles_rival, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- ── Datos del partido por definir para la página de la polla ──
create or replace function public.polla_especial()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  e jsonb := public.polla_especial_cfg();
  v_player uuid := public.polla_mi_jugador();
  pv record;
  rm record;
  v_real uuid;
  v_cierra timestamptz;
  v_fijo_local boolean;
begin
  if e is null then return null; end if;
  select id, status, played_at, home_team_id, away_team_id into pv from matches where id::text = e->>'previo_id';
  if pv.id is null then return null; end if;
  v_real := public.polla_especial_real();
  -- Siempre se hace el select (si no hay partido real, rm queda con todo en null)
  select id, status, played_at, location, home_team_id, away_team_id, home_score, away_score into rm from matches where id = v_real;
  v_fijo_local := rm.home_team_id::text = e->>'fijo_id';
  v_cierra := coalesce(pv.played_at, (e->>'played_at')::timestamptz);
  return jsonb_build_object(
    'previo_id', pv.id,
    'fase', coalesce(e->>'fase', 'semifinal'),
    'titulo', coalesce(e->>'titulo', 'Semifinal 2'),
    'played_at', coalesce(rm.played_at, (e->>'played_at')::timestamptz),
    'location', coalesce(rm.location, e->>'location'),
    'cierra', v_cierra,
    'cerrado', (pv.status <> 'scheduled' or (v_cierra is not null and v_cierra <= now()) or v_real is not null),
    'puntos_rival', coalesce((e->>'puntos_rival')::int, 3),
    'fijo', (select jsonb_build_object('id', t.id, 'name', t.name, 'logo_url', t.logo_url) from teams t where t.id::text = e->>'fijo_id'),
    'opciones', (select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'logo_url', t.logo_url)
                                  order by case when t.id = pv.home_team_id then 0 else 1 end)
                 from teams t where t.id in (pv.home_team_id, pv.away_team_id)),
    'real', case when rm.id is null then null else jsonb_build_object(
              'rival_id', case when v_fijo_local then rm.away_team_id else rm.home_team_id end,
              'status', rm.status,
              'gf', case when rm.status = 'finished' then (case when v_fijo_local then rm.home_score else rm.away_score end) end,
              'gr', case when rm.status = 'finished' then (case when v_fijo_local then rm.away_score else rm.home_score end) end) end,
    -- El rival según el pronóstico del jugador en el primer partido
    'rival_previsto', (select public.polla_perdedor(pr.goles_home, pr.goles_away, pr.penales_ganador, pv.home_team_id, pv.away_team_id)
                       from polla_pronosticos pr where pr.match_id = pv.id and pr.player_id = v_player),
    'mio', (select jsonb_build_object('gf', pp.goles_fijo, 'gr', pp.goles_rival,
                                      'pts_rival', f.pts_rival, 'pts_marcador', f.pts_marcador)
            from polla_especial_pron pp
            left join public.polla_especial_filas() f on f.player_id = pp.player_id
            where pp.previo_id = pv.id and pp.player_id = v_player),
    'participantes', (select count(*) from polla_especial_pron pp where pp.previo_id = pv.id)
  );
end $$;

-- ── Guardar pronóstico normal (con penales si es empate). El partido real del "por definir" no se pronostica aparte ──
drop function if exists public.polla_guardar(uuid, int, int);
create or replace function public.polla_guardar(p_match uuid, p_home int, p_away int, p_penales uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_player uuid := public.polla_mi_jugador();
  m record;
  v_pen uuid := p_penales;
begin
  if v_player is null then
    return jsonb_build_object('ok', false, 'error', 'Entra con tu cédula para jugar la polla.');
  end if;
  if p_home is null or p_away is null or p_home < 0 or p_away < 0 or p_home > 30 or p_away > 30 then
    return jsonb_build_object('ok', false, 'error', 'Marcador no válido.');
  end if;
  select id, tournament_id, fase, status, played_at, home_team_id, away_team_id into m from matches where id = p_match;
  if m.id is null or not public.polla_es_partido(m.fase, m.tournament_id, m.played_at)
     or m.id is not distinct from public.polla_especial_real() then
    return jsonb_build_object('ok', false, 'error', 'Este partido no está en la polla.');
  end if;
  if m.played_at is null then
    return jsonb_build_object('ok', false, 'error', 'Este partido todavía no tiene fecha. Vuelve cuando lo programen.');
  end if;
  if m.status <> 'scheduled' or m.played_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'Este partido ya empezó: no se puede cambiar el pronóstico.');
  end if;
  if p_home <> p_away then
    v_pen := null;
  elsif v_pen is not null and v_pen <> m.home_team_id and v_pen <> m.away_team_id then
    return jsonb_build_object('ok', false, 'error', 'Escoge quién gana los penales.');
  elsif v_pen is null and m.id::text = public.polla_especial_cfg()->>'previo_id' then
    return jsonb_build_object('ok', false, 'error', 'Pusiste empate: escoge quién gana los penales.');
  end if;
  insert into polla_pronosticos (match_id, player_id, goles_home, goles_away, penales_ganador)
  values (p_match, v_player, p_home, p_away, v_pen)
  on conflict (match_id, player_id) do update
    set goles_home = excluded.goles_home, goles_away = excluded.goles_away,
        penales_ganador = excluded.penales_ganador, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- ── Partidos de la polla (sin el partido real del "por definir") ──
create or replace function public.polla_partidos()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c jsonb := public.polla_config();
  v_player uuid := public.polla_mi_jugador();
  v_real uuid := public.polla_especial_real();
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
      'mio', (select jsonb_build_object('h', pp.goles_home, 'a', pp.goles_away, 'pen', pp.penales_ganador,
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
      and m.id is distinct from v_real
      and (c->>'desde' is null or m.played_at is null or m.played_at >= (c->>'desde')::timestamptz)
  ), '[]'::jsonb);
end $$;

-- ── Tabla de posiciones: suma los partidos normales + el partido por definir ──
create or replace function public.polla_ranking(p_limite int default 100)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c jsonb := public.polla_config();
  v_player uuid := public.polla_mi_jugador();
  v_real uuid := public.polla_especial_real();
begin
  if (c->>'activa')::boolean is not true or c->>'torneo_id' is null then
    return jsonb_build_object('filas', '[]'::jsonb, 'participantes', 0, 'yo', null);
  end if;
  return (
    with filas as (
      select pp.player_id,
             (case when m.status = 'finished' then public.polla_puntos(pp.goles_home, pp.goles_away, m.home_score, m.away_score, m.fase) else 0 end)::int as puntos,
             (m.status = 'finished' and pp.goles_home = m.home_score and pp.goles_away = m.away_score) as exacto,
             pp.created_at
      from polla_pronosticos pp
      join matches m on m.id = pp.match_id
      where m.tournament_id::text = c->>'torneo_id'
        and m.fase in ('cuartos','semifinal','final')
        and m.id is distinct from v_real
        and (c->>'desde' is null or m.played_at is null or m.played_at >= (c->>'desde')::timestamptz)
      union all
      select f.player_id, (f.pts_rival + f.pts_marcador)::int, f.exacto, f.created_at
      from public.polla_especial_filas() f
    ), base as (
      select player_id,
             sum(puntos)::int as puntos,
             count(*) filter (where exacto)::int as exactos,
             count(*) filter (where puntos > 0)::int as aciertos,
             count(*)::int as jugados,
             min(created_at) as primero
      from filas
      group by player_id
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

revoke execute on function public.polla_especial_filas() from public, anon, authenticated;
revoke execute on function public.polla_especial_cfg() from public, anon, authenticated;
grant execute on function public.polla_especial_guardar(int, int) to authenticated;
grant execute on function public.polla_especial() to anon, authenticated;
grant execute on function public.polla_especial_real() to anon, authenticated;
grant execute on function public.polla_partidos() to anon, authenticated;
grant execute on function public.polla_ranking(int) to anon, authenticated;
grant execute on function public.polla_guardar(uuid, int, int, uuid) to authenticated;

-- ── Activar la Semifinal 2 del Club de los Amigos ──
--   Primer partido: El Combo del Diablo vs La Maravilla (dom 20 dic, 8:30 PM)
--   Espera: MARMESAS · Semifinal 2: dom 20 dic, 10:00 PM · Old Trafford
update public.site_config
set portada_inicio = jsonb_set(coalesce(portada_inicio, '{}'::jsonb), '{polla,especial}', jsonb_build_object(
      'activa', true,
      'titulo', 'Semifinal 2',
      'fase', 'semifinal',
      'previo_id', '64221dfc-4c1b-4d33-b026-e8a7e16a9ec3',
      'fijo_id', '29b19aad-0792-4401-971e-6b733a6a1cb9',
      'played_at', '2026-12-21T03:00:00Z',
      'location', 'OLD TRAFFORD',
      'puntos_rival', 3), true),
    updated_at = now()
where id = true;

-- Que la página vea las funciones nuevas de una vez
notify pgrst, 'reload schema';

-- Comprobación: debe salir Marmesas, las dos opciones (El Combo / La Maravilla) y cerrado = false
select public.polla_especial() as semifinal_2;
