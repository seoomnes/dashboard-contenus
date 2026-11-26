-- Row Level Security : lecture pour les membres de l'école, écriture pour editeur et admin.
-- Un admin (role = 'admin' sur au moins une ligne de membres) a accès à toutes les écoles.

create function public.est_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membres where user_id = (select auth.uid()) and role = 'admin');
$$;

create function public.peut_lire(e text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.est_admin()
      or exists (select 1 from public.membres where user_id = (select auth.uid()) and ecole = e);
$$;

create function public.peut_ecrire(e text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.est_admin()
      or exists (select 1 from public.membres
                 where user_id = (select auth.uid()) and ecole = e and role in ('editeur', 'admin'));
$$;

revoke all on function public.est_admin(), public.peut_lire(text), public.peut_ecrire(text) from public, anon;
grant execute on function public.est_admin(), public.peut_lire(text), public.peut_ecrire(text) to authenticated;

-- Privilèges : aucun accès anonyme, authentifiés soumis à la RLS.
revoke all on public.ecoles, public.profils, public.membres, public.documents, public.history from anon;
grant select on public.ecoles to authenticated;
grant select, update on public.profils to authenticated;
grant select, insert, update, delete on public.membres, public.documents to authenticated;
grant select, insert on public.history to authenticated;

alter table public.ecoles    enable row level security;
alter table public.profils   enable row level security;
alter table public.membres   enable row level security;
alter table public.documents enable row level security;
alter table public.history   enable row level security;

-- ecoles : visibles par leurs membres (et les admins)
create policy ecoles_lecture on public.ecoles for select to authenticated
  using (public.peut_lire(code));

-- profils : chacun voit le sien ; les membres d'au moins une école voient les noms (historique, etc.)
create policy profils_lecture on public.profils for select to authenticated
  using (id = (select auth.uid())
         or exists (select 1 from public.membres where user_id = (select auth.uid())));
create policy profils_maj_propre on public.profils for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- membres : chacun voit ses droits ; seuls les admins gèrent les droits
create policy membres_lecture on public.membres for select to authenticated
  using (user_id = (select auth.uid()) or public.est_admin());
create policy membres_insertion on public.membres for insert to authenticated
  with check (public.est_admin());
create policy membres_maj on public.membres for update to authenticated
  using (public.est_admin()) with check (public.est_admin());
create policy membres_suppr on public.membres for delete to authenticated
  using (public.est_admin());

-- documents
create policy documents_lecture on public.documents for select to authenticated
  using (public.peut_lire(ecole));
create policy documents_insertion on public.documents for insert to authenticated
  with check (public.peut_ecrire(ecole));
create policy documents_maj on public.documents for update to authenticated
  using (public.peut_ecrire(ecole)) with check (public.peut_ecrire(ecole));
create policy documents_suppr on public.documents for delete to authenticated
  using (public.peut_ecrire(ecole));

-- history : lecture membres, ajout éditeurs/admins, journal non modifiable
create policy history_lecture on public.history for select to authenticated
  using (public.peut_lire(ecole));
create policy history_ajout on public.history for insert to authenticated
  with check (public.peut_ecrire(ecole));
