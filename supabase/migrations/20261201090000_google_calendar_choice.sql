-- SchoolOS · scelta dei calendari Google da importare
--
-- calendar_ids NULL = comportamento di default (il principale e quelli spuntati in Google Calendar).
-- Se valorizzato, sono importati solo questi calendari (anche nessuno, con elenco vuoto).

alter table public.google_connections
  add column calendar_ids text[] check (calendar_ids is null or cardinality(calendar_ids) <= 50);
