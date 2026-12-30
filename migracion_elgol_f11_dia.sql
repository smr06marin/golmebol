-- ============================================================
-- EL GOL: horario propio por cancha + Fútbol 11 de pasto natural (solo de día)
-- Cómo ejecutar: Supabase → SQL Editor → pegar todo → RUN (se puede repetir).
-- Correr DESPUÉS de migracion_elgol_rival_voley_f11.sql y ANTES de subir el código.
--
-- Fútbol 11: no tiene luz → reservas de 8:00 a.m. a 4:00 p.m. (la última termina a las 6:00 p.m.).
-- Las demás canchas siguen con el horario del escenario (4:00 p.m. a 12:00 a.m.).
-- ============================================================
begin;

alter table public.escenario_canchas add column if not exists hora_apertura int;  -- vacío = la del escenario
alter table public.escenario_canchas add column if not exists hora_cierre   int;  -- hora en que se acaba el último turno
alter table public.escenario_canchas add column if not exists superficie    text; -- sintetica | natural | arena

update public.escenario_canchas
   set hora_apertura = 8, hora_cierre = 18, superficie = 'natural'
 where escenario_id = '9ef33892-9997-4830-94fc-49f2d246dd75' and slug = 'futbol11';

update public.escenario_canchas
   set superficie = 'arena'
 where escenario_id = '9ef33892-9997-4830-94fc-49f2d246dd75' and slug = 'voley-playa';

commit;
