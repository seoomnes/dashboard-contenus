-- Realtime sur documents et history. REPLICA IDENTITY FULL pour que les événements
-- DELETE portent ecole / collection / doc_id (filtre `ecole=eq.<e>` côté client).
alter table public.documents replica identity full;
alter table public.history   replica identity full;

alter publication supabase_realtime add table public.documents, public.history;
