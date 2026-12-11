-- Hayzy: meldingen en pushabonnementen.
-- Privacy by design: geen naam, geen e-mail, geen allergieprofiel op de server.
-- Een melding = anoniem account-id + datum + score (0-10) + grof vakje (~5 km).
-- Buurtcijfers zijn alleen zichtbaar als er minstens 3 mensen in een vakje meldden.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table public.reports (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day date not null,
  score smallint not null check (score between 0 and 10),
  cell_lat numeric(5,2) not null check (cell_lat between -90 and 90),
  cell_lon numeric(5,2) not null check (cell_lon between -180 and 180),
  created_at timestamptz not null default now(),
  unique (user_id, day)
);
create index reports_day_cell on public.reports (day, cell_lat, cell_lon);

alter table public.reports enable row level security;
create policy "eigen meldingen lezen" on public.reports for select using (user_id = auth.uid());
create policy "eigen melding toevoegen" on public.reports for insert with check (user_id = auth.uid());
create policy "eigen melding aanpassen" on public.reports for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "eigen melding wissen" on public.reports for delete using (user_id = auth.uid());

-- Buurtcijfers: alleen samengevoegd, alleen vakjes met >= 3 melders.
create or replace function public.reports_near(lat double precision, lon double precision, radius_deg double precision default 0.8, for_day date default (now() at time zone 'Europe/Amsterdam')::date)
returns table (cell_lat numeric, cell_lon numeric, n bigint, avg_score numeric)
language sql stable security definer set search_path = public as $$
  select r.cell_lat, r.cell_lon, count(*) as n, round(avg(r.score)::numeric, 1) as avg_score
  from public.reports r
  where r.day = for_day
    and r.cell_lat between lat - radius_deg and lat + radius_deg
    and r.cell_lon between lon - radius_deg * 1.6 and lon + radius_deg * 1.6
  group by r.cell_lat, r.cell_lon
  having count(*) >= 3
$$;
revoke all on function public.reports_near from public;
grant execute on function public.reports_near to anon, authenticated;

create table public.push_subs (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  cell_lat numeric(5,2) not null,
  cell_lon numeric(5,2) not null,
  morning_hour smallint not null default 7 check (morning_hour between 5 and 11),
  evening boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
create policy "eigen abonnement" on public.push_subs for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Alles van mezelf wissen (account + meldingen + abonnement).
create or replace function public.delete_me() returns void
language sql security definer set search_path = public, auth as $$
  delete from auth.users where id = auth.uid();
$$;
revoke all on function public.delete_me from public;
grant execute on function public.delete_me to authenticated;

-- Meldingen ouder dan 3 jaar automatisch opruimen.
select cron.schedule('hayzy-cleanup', '15 3 * * *', $$delete from public.reports where day < current_date - interval '3 years'$$);
