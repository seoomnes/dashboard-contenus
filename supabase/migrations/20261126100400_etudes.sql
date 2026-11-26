-- Données d'étude (contenus, mots-clés, volumes) : une ligne par école, sortie du code d'index.html.
-- Lecture : membres de l'école (et admins). Écriture : admins uniquement.

create table public.etudes (
  ecole text primary key references public.ecoles (code) on update cascade on delete cascade,
  data  jsonb not null default '{}'::jsonb,
  "at"  timestamptz not null default now()
);

revoke all on public.etudes from anon;
grant select, insert, update, delete on public.etudes to authenticated;

alter table public.etudes enable row level security;

create policy etudes_lecture on public.etudes for select to authenticated
  using (public.peut_lire(ecole));
create policy etudes_insertion on public.etudes for insert to authenticated
  with check (public.est_admin());
create policy etudes_maj on public.etudes for update to authenticated
  using (public.est_admin()) with check (public.est_admin());
create policy etudes_suppr on public.etudes for delete to authenticated
  using (public.est_admin());
