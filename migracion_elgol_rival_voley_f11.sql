-- ============================================================
-- EL GOL: canchas de VÓLEY PLAYA y FÚTBOL 11 + BUSCAR RIVAL
-- Cómo ejecutar: Supabase → SQL Editor → pegar todo → RUN
-- Es seguro correrlo más de una vez. CORRERLO ANTES de subir el código.
--
-- 1. Canchas por bloque: duracion_min = 120 → solo se alquilan por 2 horas.
--    precio_hora queda POR HORA (vóley 55.000 → 110.000 las 2 horas; fútbol 11 120.000 → 240.000).
-- 2. Buscar rival (fútbol 5, 7 y 11):
--    · Un equipo publica "busco rival": el horario SIGUE LIBRE para los demás.
--    · Otro equipo toca "Jugar contra ellos" → queda el partido armado (ya ocupa la cancha).
--    · Si la cancha ACEPTA una reserva de un grupo que tiene los dos equipos, la publicación
--      "busco rival" se cancela sola (motivo guardado) y en Solicitudes sale para avisarle por WhatsApp.
-- ============================================================

begin;

-- ── Canchas ──
alter table public.escenario_canchas add column if not exists duracion_min  int not null default 60;
alter table public.escenario_canchas add column if not exists deporte       text not null default 'futbol';
alter table public.escenario_canchas add column if not exists incluye       text;
alter table public.escenario_canchas add column if not exists permite_rival boolean not null default false;

-- Las reservas ya no se limitan a futbol5/futbol7 (el escenario crea sus propias canchas)
alter table public.escenario_reservas drop constraint if exists escenario_reservas_cancha_check;

do $$
declare e uuid := '9ef33892-9997-4830-94fc-49f2d246dd75'; -- Complejo Deportivo El Gol
begin
  update public.escenario_canchas set permite_rival = true where escenario_id = e and slug in ('futbol5', 'futbol7');

  if not exists (select 1 from public.escenario_canchas where escenario_id = e and slug = 'futbol11') then
    insert into public.escenario_canchas (escenario_id, slug, nombre, precio_hora, orden, activa, duracion_min, deporte, incluye, permite_rival)
    values (e, 'futbol11', 'Cancha 11', 120000, 2, true, 120, 'futbol', 'Con árbitro', true);
  end if;

  if not exists (select 1 from public.escenario_canchas where escenario_id = e and slug = 'voley-playa') then
    insert into public.escenario_canchas (escenario_id, slug, nombre, precio_hora, orden, activa, duracion_min, deporte, incluye, permite_rival)
    values (e, 'voley-playa', 'Vóley playa', 55000, 3, true, 120, 'voley', null, false);
  end if;
end $$;

-- ── Reservas: buscar rival ──
alter table public.escenario_reservas add column if not exists busca_rival        boolean not null default false;
alter table public.escenario_reservas add column if not exists rival_nombre       text;
alter table public.escenario_reservas add column if not exists rival_telefono     text;
alter table public.escenario_reservas add column if not exists rival_equipo       text;
alter table public.escenario_reservas add column if not exists rival_at           timestamptz;
alter table public.escenario_reservas add column if not exists motivo_cancelacion text;

-- ¿Se cruzan dos horarios? ('20:00' + 120 min contra '21:00' + 60 min)
create or replace function public.esc_se_cruzan(h1 text, d1 int, h2 text, d2 int)
returns boolean language sql immutable as $$
  select (split_part(h1, ':', 1)::int * 60) < (split_part(h2, ':', 1)::int * 60 + coalesce(d2, 60))
     and (split_part(h2, ':', 1)::int * 60) < (split_part(h1, ':', 1)::int * 60 + coalesce(d1, 60))
$$;

-- Cuando un horario queda tomado de verdad (reserva ACEPTADA con los dos equipos, mantenimiento,
-- o un "busco rival" que ya encontró rival), las publicaciones "busco rival" que se cruzan se cancelan.
create or replace function public.esc_liberar_buscan_rival()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- un "busco rival" sin rival nunca quita a nadie
  if coalesce(new.busca_rival, false) and new.rival_nombre is null then return new; end if;
  -- solo cuando el horario queda tomado de verdad
  if not (new.estado in ('aceptada', 'mantenimiento') or (coalesce(new.busca_rival, false) and new.estado = 'pendiente')) then
    return new;
  end if;
  update public.escenario_reservas r
     set estado = 'cancelada', motivo_cancelacion = 'Otro grupo reservó el horario completo'
   where r.escenario_id = new.escenario_id and r.cancha = new.cancha and r.fecha = new.fecha and r.id <> new.id
     and coalesce(r.busca_rival, false) and r.rival_nombre is null
     and r.estado in ('pendiente', 'aceptada')
     and public.esc_se_cruzan(r.hora, r.duracion, new.hora, new.duracion);
  return new;
end $$;
drop trigger if exists esc_liberar_buscan_rival on public.escenario_reservas;
create trigger esc_liberar_buscan_rival
  after insert or update of estado, cancha, fecha, hora, duracion, rival_nombre on public.escenario_reservas
  for each row execute function public.esc_liberar_buscan_rival();

-- Un equipo se une como rival de una publicación "busco rival" (página pública, sin sesión)
create or replace function public.escenario_unirse_rival(p_reserva uuid, p_nombre text, p_telefono text, p_equipo text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.escenario_reservas%rowtype;
begin
  if btrim(coalesce(p_nombre, '')) = '' or btrim(coalesce(p_telefono, '')) = '' or btrim(coalesce(p_equipo, '')) = '' then
    raise exception 'Escribe tu nombre, tu WhatsApp y el nombre de tu equipo';
  end if;
  select * into r from public.escenario_reservas where id = p_reserva for update;
  if not found or not coalesce(r.busca_rival, false) or r.estado not in ('pendiente', 'aceptada') then
    raise exception 'Ese partido ya no está disponible';
  end if;
  if r.rival_nombre is not null then raise exception 'Ese equipo ya encontró rival'; end if;
  if r.fecha < (now() at time zone 'America/Bogota')::date then raise exception 'Ese partido ya pasó'; end if;
  if exists (
    select 1 from public.escenario_reservas o
     where o.escenario_id = r.escenario_id and o.cancha = r.cancha and o.fecha = r.fecha and o.id <> r.id
       and o.estado in ('pendiente', 'aceptada', 'mantenimiento')
       and not (coalesce(o.busca_rival, false) and o.rival_nombre is null)
       and public.esc_se_cruzan(o.hora, o.duracion, r.hora, r.duracion)
  ) then
    raise exception 'Ese horario ya lo reservó otro grupo';
  end if;
  update public.escenario_reservas
     set rival_nombre = left(btrim(p_nombre), 80), rival_telefono = left(btrim(p_telefono), 30),
         rival_equipo = left(btrim(p_equipo), 80), rival_at = now()
   where id = r.id;
  return jsonb_build_object('equipo', r.equipo, 'fecha', r.fecha, 'hora', r.hora, 'cancha', r.cancha, 'duracion', r.duracion);
end $$;
revoke all on function public.escenario_unirse_rival(uuid, text, text, text) from public;
grant execute on function public.escenario_unirse_rival(uuid, text, text, text) to anon, authenticated;

-- Ocupación pública (sin teléfonos) + datos de buscar rival
create or replace function public.escenario_ocupacion(p_escenario_id uuid, p_cancha text default null, p_fecha date default null)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'cancha', r.cancha, 'fecha', r.fecha, 'hora', r.hora, 'duracion', r.duracion,
           'estado', r.estado, 'nombre', r.nombre, 'equipo', r.equipo,
           'busca_rival', coalesce(r.busca_rival, false), 'con_rival', r.rival_nombre is not null, 'rival_equipo', r.rival_equipo)), '[]'::jsonb)
  from public.escenario_reservas r
  where r.escenario_id = p_escenario_id
    and (p_cancha is null or r.cancha::text = p_cancha)
    and (p_fecha is null or r.fecha::text = p_fecha::text);
$$;
revoke all on function public.escenario_ocupacion(uuid, text, date) from public;
grant execute on function public.escenario_ocupacion(uuid, text, date) to anon, authenticated;

commit;

-- Revisión (opcional): deben salir 4 canchas activas
-- select slug, nombre, precio_hora, duracion_min, incluye, permite_rival from escenario_canchas
--  where escenario_id = '9ef33892-9997-4830-94fc-49f2d246dd75' and activa order by orden;
