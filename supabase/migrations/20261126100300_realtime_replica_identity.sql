-- Correctif de 20261126100200 : REPLICA IDENTITY FULL est inutile ici.
-- Realtime ne filtre pas les événements DELETE et, avec la RLS active, `old` ne contient que la
-- clé primaire. Le client retrouve la ligne supprimée par son id. On revient à l'identité par défaut
-- (clé primaire) pour ne jamais diffuser le contenu d'une ligne supprimée.
alter table public.documents replica identity default;
alter table public.history   replica identity default;
