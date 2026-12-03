-- ── RÉCORD GLOBAL DEL JUEGO DEL BALÓN (dominadas de la página de inicio) ─────────────────────────
-- Guarda cada vez que alguien SUPERA el récord de todo Golmebol (nombre + número de dominadas).
-- La página de inicio lee el récord más alto y lo muestra a todos; quien lo supera escribe su nombre.
--
-- CONTRA TRAMPAS (todo lo revisa la base de datos, no el celular):
--  · Nadie escribe directo en las tablas: solo por las dos funciones de abajo.
--  · Cada ronda se abre en el servidor apenas se da la primera dominada (iniciar_ronda_dominadas) y el servidor
--    anota la hora. Al guardar el récord se mandan los tiempos de cada toque y el servidor revisa:
--      - que la ronda exista, no se haya usado antes y sea reciente;
--      - que haya un tiempo por cada dominada, en orden, con al menos 0,25 s entre toque y toque
--        (más rápido es imposible en el juego);
--      - que el tiempo total cuadre con el reloj del servidor (no se puede inventar una ronda larga en 2 segundos);
--      - que de verdad supere el récord.
--  · Solo se abren rondas desde CELULAR (se revisa el navegador) y con un máximo de rondas por minuto.
--  · Si aun así aparece un récord falso, se borra en Supabase → Table Editor → dominadas_records.
--
-- Correr UNA vez en Supabase → SQL Editor (se puede volver a correr sin problema).

create table if not exists public.dominadas_records (
  id          bigserial primary key,
  nombre      text        not null check (char_length(nombre) between 2 and 24),
  toques      integer     not null check (toques between 1 and 2000),
  sesion      text,
  creado_at   timestamptz not null default now()
);
create index if not exists dominadas_records_toques_idx on public.dominadas_records (toques desc, creado_at asc);

create table if not exists public.dominadas_rondas (
  id      uuid        primary key default gen_random_uuid(),
  sesion  text,
  inicio  timestamptz not null default now(),
  usada   boolean     not null default false
);
create index if not exists dominadas_rondas_sesion_idx on public.dominadas_rondas (sesion, inicio desc);

alter table public.dominadas_records enable row level security;
alter table public.dominadas_rondas  enable row level security;

drop policy if exists "dominadas_records leer" on public.dominadas_records;
create policy "dominadas_records leer" on public.dominadas_records for select using (true);
-- dominadas_rondas: sin políticas (nadie la lee ni la escribe directo; solo las funciones)

-- Versión anterior de la función (si se alcanzó a crear)
drop function if exists public.registrar_record_dominadas(text, integer, text);

-- ¿El navegador que llama es de celular?
create or replace function public.es_celular_dominadas()
returns boolean
language sql
stable
as $$
  select coalesce(current_setting('request.headers', true)::json ->> 'user-agent', '') ~* '(android|iphone|ipad|ipod|mobile)'
$$;

-- 1) Abre una ronda (se llama en la primera dominada). Devuelve el id de la ronda, o null si no se permite.
create or replace function public.iniciar_ronda_dominadas(p_sesion text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not es_celular_dominadas() then return null; end if;
  if p_sesion is null or char_length(p_sesion) < 8 then return null; end if;
  -- máximo 30 rondas por minuto por celular
  if (select count(*) from dominadas_rondas where sesion = p_sesion and inicio > now() - interval '1 minute') >= 30 then
    return null;
  end if;
  -- limpieza: las rondas de más de un día ya no sirven
  delete from dominadas_rondas where inicio < now() - interval '1 day';
  insert into dominadas_rondas (sesion) values (left(p_sesion, 64)) returning id into v_id;
  return v_id;
end;
$$;

-- 2) Guarda el récord si todo cuadra. p_tiempos: milisegundos de cada toque desde el primero (el primero es 0).
create or replace function public.registrar_record_dominadas(p_ronda uuid, p_nombre text, p_toques integer, p_tiempos integer[])
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nombre    text := regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
  v_ronda     dominadas_rondas%rowtype;
  v_pasado_ms bigint;
  v_actual    integer;
  i           integer;
begin
  if not es_celular_dominadas() then
    return json_build_object('ok', false, 'error', 'El récord solo se guarda jugando desde el celular');
  end if;
  if char_length(v_nombre) < 2 or char_length(v_nombre) > 24 then
    return json_build_object('ok', false, 'error', 'El nombre debe tener entre 2 y 24 letras');
  end if;
  if p_toques is null or p_toques < 1 or p_toques > 2000 then
    return json_build_object('ok', false, 'error', 'Número de dominadas no válido');
  end if;

  select * into v_ronda from dominadas_rondas where id = p_ronda for update;
  if not found or v_ronda.usada or v_ronda.inicio < now() - interval '2 hours' then
    return json_build_object('ok', false, 'error', 'Esta ronda no se puede guardar');
  end if;
  update dominadas_rondas set usada = true where id = p_ronda;   -- una ronda solo se usa una vez

  -- Los tiempos de cada toque: uno por dominada, en orden y con al menos 250 ms entre uno y otro
  if p_tiempos is null or coalesce(array_length(p_tiempos, 1), 0) <> p_toques or p_tiempos[1] <> 0 then
    return json_build_object('ok', false, 'error', 'La ronda no cuadra');
  end if;
  for i in 2 .. p_toques loop
    if p_tiempos[i] - p_tiempos[i - 1] < 250 then
      return json_build_object('ok', false, 'error', 'La ronda no cuadra');
    end if;
  end loop;
  -- El tiempo total tiene que caber en lo que pasó de verdad desde que se abrió la ronda (con 5 s de margen por la señal)
  v_pasado_ms := floor(extract(epoch from (now() - v_ronda.inicio)) * 1000);
  if p_tiempos[p_toques] > v_pasado_ms + 5000 then
    return json_build_object('ok', false, 'error', 'La ronda no cuadra');
  end if;

  select max(toques) into v_actual from dominadas_records;
  if v_actual is not null and p_toques <= v_actual then
    return json_build_object('ok', false, 'error', 'Ese número ya no supera el récord', 'record', v_actual);
  end if;
  insert into dominadas_records (nombre, toques, sesion) values (v_nombre, p_toques, v_ronda.sesion);
  return json_build_object('ok', true, 'record', p_toques, 'nombre', v_nombre);
end;
$$;

revoke all on function public.iniciar_ronda_dominadas(text) from public;
revoke all on function public.registrar_record_dominadas(uuid, text, integer, integer[]) from public;
grant execute on function public.iniciar_ronda_dominadas(text) to anon, authenticated;
grant execute on function public.registrar_record_dominadas(uuid, text, integer, integer[]) to anon, authenticated;

-- Verificación: debe devolver 0 filas al principio
select nombre, toques, creado_at from public.dominadas_records order by toques desc limit 5;

-- ── RÉCORDS QUE YA ESTABAN GUARDADOS EN CADA CELULAR (de antes del récord de Golmebol) ──────────────
-- Antes, cada celular guardaba solo su propio récord. Cuando alguien vuelve a jugar y el récord de su celular es
-- más alto que el de Golmebol, se le ofrece subirlo con su nombre. Como esos récords se hicieron antes de la
-- validación por rondas, quedan marcados como verificado = false y con reglas más estrictas:
--   · solo desde celular, una sola vez por celular, máximo 300 dominadas y tiene que superar el récord actual.
-- Si alguno se ve falso, se borra en Supabase → Table Editor → dominadas_records (columna verificado = false).
alter table public.dominadas_records add column if not exists verificado boolean not null default true;

create or replace function public.registrar_record_anterior_dominadas(p_nombre text, p_toques integer, p_sesion text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nombre text := regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
  v_actual integer;
begin
  if not es_celular_dominadas() then
    return json_build_object('ok', false, 'error', 'El récord solo se guarda desde el celular');
  end if;
  if char_length(v_nombre) < 2 or char_length(v_nombre) > 24 then
    return json_build_object('ok', false, 'error', 'El nombre debe tener entre 2 y 24 letras');
  end if;
  if p_toques is null or p_toques < 1 or p_toques > 300 then
    return json_build_object('ok', false, 'error', 'Número de dominadas no válido');
  end if;
  if p_sesion is null or char_length(p_sesion) < 8 then
    return json_build_object('ok', false, 'error', 'No se pudo identificar el celular');
  end if;
  if exists (select 1 from dominadas_records where sesion = left(p_sesion, 64) and not verificado) then
    return json_build_object('ok', false, 'error', 'Ya subiste el récord de este celular');
  end if;
  select max(toques) into v_actual from dominadas_records;
  if v_actual is not null and p_toques <= v_actual then
    return json_build_object('ok', false, 'error', 'Ese número ya no supera el récord', 'record', v_actual);
  end if;
  insert into dominadas_records (nombre, toques, sesion, verificado) values (v_nombre, p_toques, left(p_sesion, 64), false);
  return json_build_object('ok', true, 'record', p_toques, 'nombre', v_nombre);
end;
$$;

revoke all on function public.registrar_record_anterior_dominadas(text, integer, text) from public;
grant execute on function public.registrar_record_anterior_dominadas(text, integer, text) to anon, authenticated;
