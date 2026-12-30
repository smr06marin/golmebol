-- ═══════════════════════════════════════════════════════════════════════════
-- PRÉSTAMOS (golmebol.com/lorena)
-- Cuaderno digital de préstamos: clientes, préstamos, pagos diarios e historial.
--
-- · Interés: por cada 100.000 prestados se pagan 32.000 (32 %). Se puede cambiar por préstamo.
-- · Total a pagar = préstamo + interés. El saldo baja solo con cada pago.
-- · NADIE sin correo y contraseña puede ver ni cambiar nada (ni siquiera la lista).
--   Solo entran los correos que estén en la tabla prest_admins.
-- · Todo cambio (crear, editar o borrar un pago o un préstamo) queda en prest_historial,
--   con quién lo hizo y cómo estaba antes.
-- · Nada se borra en cascada: un préstamo con pagos no se puede borrar, solo "anular".
--
-- Se puede correr varias veces sin problema.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── Quién puede entrar ──────────────────────────────────────────────────────
create table if not exists public.prest_admins (
  email      text primary key,
  nombre     text,
  created_at timestamptz not null default now()
);
alter table public.prest_admins enable row level security;
revoke all on public.prest_admins from anon, authenticated;

create or replace function public.prest_es_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from prest_admins
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
$$;
revoke all on function public.prest_es_admin() from public, anon;
grant execute on function public.prest_es_admin() to authenticated;

-- ── Clientes ────────────────────────────────────────────────────────────────
create table if not exists public.prest_clientes (
  id         uuid primary key default gen_random_uuid(),
  nombre     text not null check (length(trim(nombre)) > 0),
  telefono   text,
  nota       text,
  activo     boolean not null default true,
  created_at timestamptz not null default now()
);

-- ── Préstamos ───────────────────────────────────────────────────────────────
create table if not exists public.prest_prestamos (
  id             uuid primary key default gen_random_uuid(),
  cliente_id     uuid not null references public.prest_clientes(id) on delete restrict,
  monto          numeric(14,0) not null check (monto > 0),
  interes_pct    numeric(6,2)  not null default 32 check (interes_pct >= 0 and interes_pct <= 200),
  total          numeric(14,0) generated always as (round(monto * (1 + interes_pct / 100))) stored,
  cuota_diaria   numeric(14,0) not null check (cuota_diaria > 0),
  fecha_prestamo date not null default ((now() at time zone 'America/Bogota')::date),
  fecha_inicio   date not null,  -- primer día que se cobra la cuota
  estado         text not null default 'activo' check (estado in ('activo', 'pagado', 'anulado')),
  nota           text,
  created_at     timestamptz not null default now()
);
create index if not exists prest_prestamos_cliente_idx on public.prest_prestamos(cliente_id);
create index if not exists prest_prestamos_estado_idx on public.prest_prestamos(estado);

-- ── Pagos (uno por cada vez que el cliente paga) ───────────────────────────
create table if not exists public.prest_pagos (
  id          uuid primary key default gen_random_uuid(),
  prestamo_id uuid not null references public.prest_prestamos(id) on delete restrict,
  fecha       date not null default ((now() at time zone 'America/Bogota')::date),
  valor       numeric(14,0) not null check (valor > 0),
  nota        text,
  creado_por  text default (auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now()
);
-- Hora en que pagó y cómo pagó (se puede dividir: [{"medio":"efectivo","valor":20000},{"medio":"nequi","valor":10000}])
-- Medios: efectivo, nequi, daviplata, llave (y "anterior" = lo que pagó antes de pasarlo a la app)
alter table public.prest_pagos add column if not exists hora   time;
alter table public.prest_pagos add column if not exists medios jsonb not null default '[]'::jsonb;
create index if not exists prest_pagos_prestamo_idx on public.prest_pagos(prestamo_id);
create index if not exists prest_pagos_fecha_idx on public.prest_pagos(fecha);

-- ── Historial de todos los cambios ─────────────────────────────────────────
create table if not exists public.prest_historial (
  id          bigserial primary key,
  tabla       text not null,
  registro_id uuid,
  prestamo_id uuid,
  accion      text not null,           -- crear / editar / borrar
  antes       jsonb,
  despues     jsonb,
  usuario     text,
  fecha       timestamptz not null default now()
);
create index if not exists prest_historial_prestamo_idx on public.prest_historial(prestamo_id, fecha desc);

create or replace function public.prest_registrar_cambio()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  fila jsonb := to_jsonb(coalesce(new, old));
  pid  uuid;
begin
  pid := case tg_table_name
           when 'prest_pagos' then (fila ->> 'prestamo_id')::uuid
           when 'prest_no_pagos' then (fila ->> 'prestamo_id')::uuid
           when 'prest_cobros' then (fila ->> 'prestamo_id')::uuid
           when 'prest_acuerdos' then (fila ->> 'prestamo_id')::uuid
           when 'prest_recargos' then (fila ->> 'prestamo_id')::uuid
           when 'prest_prestamos' then (fila ->> 'id')::uuid
           else null
         end;
  insert into prest_historial (tabla, registro_id, prestamo_id, accion, antes, despues, usuario)
  values (
    tg_table_name,
    (fila ->> 'id')::uuid,
    pid,
    case tg_op when 'INSERT' then 'crear' when 'UPDATE' then 'editar' else 'borrar' end,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end,
    coalesce(auth.jwt() ->> 'email', 'sistema')
  );
  return coalesce(new, old);
end $$;

drop trigger if exists prest_hist_clientes on public.prest_clientes;
create trigger prest_hist_clientes after insert or update or delete on public.prest_clientes
  for each row execute function public.prest_registrar_cambio();
drop trigger if exists prest_hist_prestamos on public.prest_prestamos;
create trigger prest_hist_prestamos after insert or update or delete on public.prest_prestamos
  for each row execute function public.prest_registrar_cambio();
drop trigger if exists prest_hist_pagos on public.prest_pagos;
create trigger prest_hist_pagos after insert or update or delete on public.prest_pagos
  for each row execute function public.prest_registrar_cambio();

-- ── Cuando el saldo llega a 0 el préstamo queda "pagado" solo (y vuelve a "activo" si se corrige un pago) ──
create or replace function public.prest_actualizar_estado()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  pid    uuid := coalesce(new.prestamo_id, old.prestamo_id);
  pagado numeric;
  tot    numeric;
begin
  select coalesce(sum(valor), 0) into pagado from prest_pagos where prestamo_id = pid;
  select total into tot from prest_prestamos where id = pid;
  update prest_prestamos
     set estado = case when pagado >= tot then 'pagado' else 'activo' end
   where id = pid
     and estado <> 'anulado'
     and estado <> case when pagado >= tot then 'pagado' else 'activo' end;
  return null;
end $$;

drop trigger if exists prest_estado_pagos on public.prest_pagos;
create trigger prest_estado_pagos after insert or update or delete on public.prest_pagos
  for each row execute function public.prest_actualizar_estado();

-- ── Seguridad: solo los correos de prest_admins ────────────────────────────
alter table public.prest_clientes  enable row level security;
alter table public.prest_prestamos enable row level security;
alter table public.prest_pagos     enable row level security;
alter table public.prest_historial enable row level security;

revoke all on public.prest_clientes, public.prest_prestamos, public.prest_pagos, public.prest_historial from anon;
grant select, insert, update on public.prest_clientes, public.prest_prestamos to authenticated;
grant select, insert, update, delete on public.prest_pagos to authenticated;
grant select on public.prest_historial to authenticated;
revoke insert, update, delete on public.prest_historial from authenticated;

drop policy if exists prest_clientes_admin on public.prest_clientes;
create policy prest_clientes_admin on public.prest_clientes for all to authenticated
  using (public.prest_es_admin()) with check (public.prest_es_admin());

drop policy if exists prest_prestamos_admin on public.prest_prestamos;
create policy prest_prestamos_admin on public.prest_prestamos for all to authenticated
  using (public.prest_es_admin()) with check (public.prest_es_admin());

drop policy if exists prest_pagos_admin on public.prest_pagos;
create policy prest_pagos_admin on public.prest_pagos for all to authenticated
  using (public.prest_es_admin()) with check (public.prest_es_admin());

drop policy if exists prest_historial_admin on public.prest_historial;
create policy prest_historial_admin on public.prest_historial for select to authenticated
  using (public.prest_es_admin());

-- ═══════════════════════════════════════════════════════════════════════════
-- DAR ACCESO A UNA PERSONA (después de crearle el usuario en Supabase → Authentication):
--   insert into public.prest_admins (email, nombre) values ('correo@ejemplo.com', 'Lorena')
--   on conflict (email) do nothing;
-- QUITAR ACCESO:
--   delete from public.prest_admins where email = 'correo@ejemplo.com';
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- RENOVACIÓN
-- El cliente todavía debe (ej. 80.000) y pide un préstamo nuevo (ej. 200.000):
--   · Del nuevo préstamo se descuenta lo que debe → el préstamo viejo queda PAGADO
--     (con un pago marcado "renovación", que no cuenta como plata recibida).
--   · Se le entrega el resto (200.000 − 80.000 = 120.000).
--   · El préstamo nuevo cobra su interés sobre los 200.000 y los días empiezan otra vez desde cero.
-- Todo pasa junto en una sola operación: o se hace completo o no se hace nada.
-- ═══════════════════════════════════════════════════════════════════════════
alter table public.prest_prestamos add column if not exists renovacion_de uuid references public.prest_prestamos(id) on delete restrict;
alter table public.prest_prestamos add column if not exists entregado numeric(14,0);

-- Forma de pago: diario (cada día de cobro), semanal (cada 7 días) o quincenal (cada 15 días).
-- cuota_diaria = valor de cada cuota (del día, de la semana o de la quincena).
-- num_cuotas = cuántas semanas/quincenas (la última cuota se ajusta a lo que falte). En diario va vacío.
alter table public.prest_prestamos add column if not exists frecuencia text not null default 'diario';
alter table public.prest_prestamos add column if not exists num_cuotas int;
-- Día fijo de cobro para semanal / quincenal (0 = domingo … 6 = sábado). Ej: "los sábados"
alter table public.prest_prestamos add column if not exists dia_cobro smallint;
alter table public.prest_prestamos drop constraint if exists prest_prestamos_dia_cobro_check;
alter table public.prest_prestamos add constraint prest_prestamos_dia_cobro_check check (dia_cobro is null or dia_cobro between 0 and 6);
alter table public.prest_prestamos drop constraint if exists prest_prestamos_frecuencia_check;
alter table public.prest_prestamos add constraint prest_prestamos_frecuencia_check check (frecuencia in ('diario', 'semanal', 'quincenal', 'mensual'));

drop function if exists public.prest_renovar(uuid, numeric, numeric, numeric, date, text);
drop function if exists public.prest_renovar(uuid, numeric, numeric, numeric, date, text, text, int);
create or replace function public.prest_renovar(
  p_anterior uuid, p_monto numeric, p_interes numeric, p_cuota numeric, p_inicio date, p_nota text default null,
  p_frecuencia text default 'diario', p_num_cuotas int default null, p_dia_cobro smallint default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  ant    prest_prestamos%rowtype;
  pagado numeric;
  saldo  numeric;
  nuevo  uuid;
  hoy    date := (now() at time zone 'America/Bogota')::date;
  ahora  time := (now() at time zone 'America/Bogota')::time(0);
begin
  if not prest_es_admin() then raise exception 'sin permiso'; end if;
  if coalesce(p_monto, 0) <= 0 or coalesce(p_cuota, 0) <= 0 then raise exception 'valores invalidos'; end if;
  select * into ant from prest_prestamos where id = p_anterior for update;
  if not found or ant.estado = 'anulado' then raise exception 'prestamo no encontrado'; end if;
  select coalesce(sum(valor), 0) into pagado from prest_pagos where prestamo_id = p_anterior;
  saldo := greatest(0, ant.total + coalesce((select sum(valor) from prest_recargos where prestamo_id = p_anterior), 0) - pagado);
  if saldo > p_monto then raise exception 'El nuevo prestamo debe ser mayor a lo que todavia debe (%)', saldo; end if;

  insert into prest_prestamos (cliente_id, monto, interes_pct, cuota_diaria, frecuencia, num_cuotas, dia_cobro, fecha_prestamo, fecha_inicio, nota, renovacion_de, entregado)
  values (ant.cliente_id, p_monto, coalesce(p_interes, 32), p_cuota, coalesce(p_frecuencia, 'diario'),
          case when coalesce(p_frecuencia, 'diario') = 'diario' then null else p_num_cuotas end,
          case when coalesce(p_frecuencia, 'diario') in ('semanal', 'quincenal') then p_dia_cobro else null end,
          hoy, coalesce(p_inicio, hoy + 1), p_nota, ant.id, p_monto - saldo)
  returning id into nuevo;

  if saldo > 0 then
    insert into prest_pagos (prestamo_id, fecha, hora, valor, medios, nota)
    values (ant.id, hoy, ahora, saldo,
            jsonb_build_array(jsonb_build_object('medio', 'renovacion', 'valor', saldo)),
            'Renovación: se descontó del nuevo préstamo');
  end if;
  return nuevo;
end $$;
revoke all on function public.prest_renovar(uuid, numeric, numeric, numeric, date, text, text, int, smallint) from public, anon;
grant execute on function public.prest_renovar(uuid, numeric, numeric, numeric, date, text, text, int, smallint) to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
-- "NO PAGÓ": marca del día en que el cliente no pagó (queda en el historial y en el PDF)
-- ═══════════════════════════════════════════════════════════════════════════
create table if not exists public.prest_no_pagos (
  id          uuid primary key default gen_random_uuid(),
  prestamo_id uuid not null references public.prest_prestamos(id) on delete restrict,
  fecha       date not null,
  nota        text,
  creado_por  text default (auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now(),
  unique (prestamo_id, fecha)
);
alter table public.prest_no_pagos enable row level security;
revoke all on public.prest_no_pagos from anon;
grant select, insert, update, delete on public.prest_no_pagos to authenticated;
drop policy if exists prest_no_pagos_admin on public.prest_no_pagos;
create policy prest_no_pagos_admin on public.prest_no_pagos for all to authenticated
  using (public.prest_es_admin()) with check (public.prest_es_admin());
drop trigger if exists prest_hist_no_pagos on public.prest_no_pagos;
create trigger prest_hist_no_pagos after insert or update or delete on public.prest_no_pagos
  for each row execute function public.prest_registrar_cambio();

-- ═══════════════════════════════════════════════════════════════════════════
-- COBROS POR WHATSAPP: queda anotado a quién se le escribió, cuándo y qué mensaje
-- (la app no deja escribirle a la misma persona más de una vez al día — Ley 2300 de 2023)
-- ═══════════════════════════════════════════════════════════════════════════
create table if not exists public.prest_cobros (
  id          uuid primary key default gen_random_uuid(),
  prestamo_id uuid not null references public.prest_prestamos(id) on delete restrict,
  fecha       date not null default ((now() at time zone 'America/Bogota')::date),
  mensaje     text,
  creado_por  text default (auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now()
);
create index if not exists prest_cobros_prestamo_idx on public.prest_cobros(prestamo_id, fecha);
alter table public.prest_cobros enable row level security;
revoke all on public.prest_cobros from anon;
grant select, insert on public.prest_cobros to authenticated;
drop policy if exists prest_cobros_admin on public.prest_cobros;
create policy prest_cobros_admin on public.prest_cobros for all to authenticated
  using (public.prest_es_admin()) with check (public.prest_es_admin());
drop trigger if exists prest_hist_cobros on public.prest_cobros;
create trigger prest_hist_cobros after insert on public.prest_cobros
  for each row execute function public.prest_registrar_cambio();

-- ═══════════════════════════════════════════════════════════════════════════
-- INTERÉS POR RETRASO (MORA)
-- Si ya pasó la fecha en que debía terminar de pagar y todavía debe, la app calcula
-- 2 % diario (días de cobro: sin domingos ni festivos) sobre lo que debe.
-- Solo se suma cuando la persona lo aprueba ("Aplicar"); queda aquí y en el historial.
-- ═══════════════════════════════════════════════════════════════════════════
create table if not exists public.prest_recargos (
  id          uuid primary key default gen_random_uuid(),
  prestamo_id uuid not null references public.prest_prestamos(id) on delete restrict,
  fecha       date not null default ((now() at time zone 'America/Bogota')::date), -- día en que se aplicó
  desde       date,            -- primer día de retraso que cubre
  hasta       date,            -- último día de retraso que cubre
  dias        int,
  pct         numeric(6,2),
  base        numeric(14,0),   -- lo que debía cuando se calculó
  valor       numeric(14,0) not null check (valor > 0),
  nota        text,
  creado_por  text default (auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now()
);
create index if not exists prest_recargos_prestamo_idx on public.prest_recargos(prestamo_id);
alter table public.prest_recargos enable row level security;
revoke all on public.prest_recargos from anon;
grant select, insert, update, delete on public.prest_recargos to authenticated;
drop policy if exists prest_recargos_admin on public.prest_recargos;
create policy prest_recargos_admin on public.prest_recargos for all to authenticated
  using (public.prest_es_admin()) with check (public.prest_es_admin());
drop trigger if exists prest_hist_recargos on public.prest_recargos;
create trigger prest_hist_recargos after insert or update or delete on public.prest_recargos
  for each row execute function public.prest_registrar_cambio();

-- El estado (activo / pagado) cuenta también los intereses por retraso
create or replace function public.prest_actualizar_estado()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  pid    uuid := coalesce(new.prestamo_id, old.prestamo_id);
  pagado numeric;
  tot    numeric;
begin
  select coalesce(sum(valor), 0) into pagado from prest_pagos where prestamo_id = pid;
  select p.total + coalesce((select sum(r.valor) from prest_recargos r where r.prestamo_id = pid), 0)
    into tot from prest_prestamos p where p.id = pid;
  update prest_prestamos
     set estado = case when pagado >= tot then 'pagado' else 'activo' end
   where id = pid
     and estado <> 'anulado'
     and estado <> case when pagado >= tot then 'pagado' else 'activo' end;
  return null;
end $$;
drop trigger if exists prest_estado_recargos on public.prest_recargos;
create trigger prest_estado_recargos after insert or update or delete on public.prest_recargos
  for each row execute function public.prest_actualizar_estado();

-- ═══════════════════════════════════════════════════════════════════════════
-- UBICACIONES DE LOS CLIENTES (una o varias: casa, trabajo, negocio…)
-- Punto GPS o link de Google Maps + dirección + descripción, para que cualquiera
-- que vaya a recoger sepa llegar.
-- ═══════════════════════════════════════════════════════════════════════════
create table if not exists public.prest_ubicaciones (
  id          uuid primary key default gen_random_uuid(),
  cliente_id  uuid not null references public.prest_clientes(id) on delete restrict,
  nombre      text not null default 'Casa',
  lat         double precision,
  lng         double precision,
  link        text,
  direccion   text,   -- ej: Mz 6 Casa 8, barrio La Patria
  nota        text,   -- ej: casa de rejas blancas, segundo piso
  creado_por  text default (auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now()
);
create index if not exists prest_ubicaciones_cliente_idx on public.prest_ubicaciones(cliente_id);
alter table public.prest_ubicaciones enable row level security;
revoke all on public.prest_ubicaciones from anon;
grant select, insert, update, delete on public.prest_ubicaciones to authenticated;
drop policy if exists prest_ubicaciones_admin on public.prest_ubicaciones;
create policy prest_ubicaciones_admin on public.prest_ubicaciones for all to authenticated
  using (public.prest_es_admin()) with check (public.prest_es_admin());
drop trigger if exists prest_hist_ubicaciones on public.prest_ubicaciones;
create trigger prest_hist_ubicaciones after insert or update or delete on public.prest_ubicaciones
  for each row execute function public.prest_registrar_cambio();

-- ═══════════════════════════════════════════════════════════════════════════
-- CUÁNDO SE LE COBRA: día que dice el cliente ("venga el viernes").
-- Hasta ese día no sale en la ruta; ese día sale primero.
-- ═══════════════════════════════════════════════════════════════════════════
create table if not exists public.prest_acuerdos (
  id          uuid primary key default gen_random_uuid(),
  prestamo_id uuid not null references public.prest_prestamos(id) on delete restrict,
  fecha_cobro date not null,
  nota        text,
  creado_por  text default (auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now()
);
create index if not exists prest_acuerdos_prestamo_idx on public.prest_acuerdos(prestamo_id, created_at);
alter table public.prest_acuerdos enable row level security;
revoke all on public.prest_acuerdos from anon;
grant select, insert, update, delete on public.prest_acuerdos to authenticated;
drop policy if exists prest_acuerdos_admin on public.prest_acuerdos;
create policy prest_acuerdos_admin on public.prest_acuerdos for all to authenticated
  using (public.prest_es_admin()) with check (public.prest_es_admin());
drop trigger if exists prest_hist_acuerdos on public.prest_acuerdos;
create trigger prest_hist_acuerdos after insert or update or delete on public.prest_acuerdos
  for each row execute function public.prest_registrar_cambio();


-- ═══════════════════════════════════════════════════════════════════════════
-- GASTOS (gasolina, compras, otros) para la contabilidad del mes:
-- ganancia por intereses − gastos = ganancia libre.
-- ═══════════════════════════════════════════════════════════════════════════
create table if not exists public.prest_gastos (
  id          uuid primary key default gen_random_uuid(),
  fecha       date not null default ((now() at time zone 'America/Bogota')::date),
  categoria   text not null default 'otros' check (categoria in ('gasolina', 'compras', 'otros')),
  valor       numeric(14,0) not null check (valor > 0),
  nota        text,
  creado_por  text default (auth.jwt() ->> 'email'),
  created_at  timestamptz not null default now()
);
create index if not exists prest_gastos_fecha_idx on public.prest_gastos(fecha);
alter table public.prest_gastos enable row level security;
revoke all on public.prest_gastos from anon;
grant select, insert, update, delete on public.prest_gastos to authenticated;
drop policy if exists prest_gastos_admin on public.prest_gastos;
create policy prest_gastos_admin on public.prest_gastos for all to authenticated
  using (public.prest_es_admin()) with check (public.prest_es_admin());
