-- Schéma du dashboard contenus Omnes : écoles, profils, membres, documents, history.
-- Les chemins Firestore-like ecoles/<ecole>/<collection>/<doc_id> sont reproduits
-- par documents(ecole, collection, doc_id) ; ecoles/<ecole>/history par history.

create table public.ecoles (
  code text primary key check (code ~ '^[a-z0-9-]+$'),
  nom  text not null
);

insert into public.ecoles (code, nom) values
  ('inseec', 'INSEEC'),
  ('heip',   'HEIP'),
  ('ium',    'IUM');

create table public.profils (
  id    uuid primary key references auth.users on delete cascade,
  nom   text not null default '',
  email text
);

create table public.membres (
  user_id uuid not null references auth.users on delete cascade,
  ecole   text not null references public.ecoles (code) on update cascade on delete cascade,
  role    text not null check (role in ('lecteur', 'editeur', 'admin')),
  primary key (user_id, ecole)
);
create index membres_ecole_idx on public.membres (ecole);

create table public.documents (
  id         bigint generated always as identity primary key,
  ecole      text not null references public.ecoles (code) on update cascade on delete cascade,
  collection text not null,
  doc_id     text not null,
  data       jsonb not null default '{}'::jsonb,
  "by"       uuid references auth.users on delete set null default auth.uid(),
  "at"       timestamptz not null default now(),
  version    integer not null default 1,
  constraint documents_chemin_uniq unique (ecole, collection, doc_id)
);

create table public.history (
  id    uuid primary key default gen_random_uuid(),
  ecole text not null references public.ecoles (code) on update cascade on delete cascade,
  data  jsonb not null default '{}'::jsonb,
  "by"  uuid references auth.users on delete set null default auth.uid(),
  "at"  timestamptz not null default now()
);
create index history_ecole_at_idx on public.history (ecole, "at" desc);

-- Chaque mise à jour d'un document incrémente sa version (détection de conflits côté client).
create function public.documents_bump_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.version := old.version + 1;
  return new;
end $$;

create trigger documents_bump_version
  before update on public.documents
  for each row execute function public.documents_bump_version();

-- Création automatique du profil à l'inscription d'un utilisateur.
create function public.creer_profil() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profils (id, nom, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'nom', ''), new.email)
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.creer_profil();

-- Profils des utilisateurs déjà existants.
insert into public.profils (id, nom, email)
select id, coalesce(raw_user_meta_data ->> 'nom', ''), email from auth.users
on conflict (id) do nothing;
