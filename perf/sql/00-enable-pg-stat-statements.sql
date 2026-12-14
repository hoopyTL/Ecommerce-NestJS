-- Enable pg_stat_statements idempotently on an existing PostgreSQL 16 volume
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
SELECT pg_stat_statements_reset();
SHOW shared_preload_libraries;
SELECT count(*) AS pg_stat_statements_initial_rows FROM pg_stat_statements;
