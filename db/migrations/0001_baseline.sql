-- 0001_baseline
--
-- Operational baseline only. There is not a single domain table here on purpose:
-- accounts, transactions and postings are designed and written in S2, and the
-- money representation is decided in S1.
--
-- Pin the database to UTC. Every timestamp in this system is stored as
-- timestamptz and reasoned about in UTC; a developer laptop sitting in
-- America/Argentina/Buenos_Aires must not change how a settlement window is
-- bucketed. This is a database-level default, so it applies to new connections,
-- not to the one running this migration.
DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), 'UTC');
END
$$;
