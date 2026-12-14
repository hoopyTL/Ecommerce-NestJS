-- Audit Top-15 SQL statements, RBAC query volume, PostgreSQL HOT Update ratio on SKU, and table/index sizes
-- Run via: docker exec -i ecommerce_postgres psql -U postgres -d ecommerce_db < perf/sql/02-pg-stat-top-and-hot-audit.sql

\pset pager off

\echo '=== 1. Top 15 Statements by Total Execution Time (pg_stat_statements) ==='
SELECT
  calls,
  round(total_exec_time::numeric, 2) AS total_ms,
  round(mean_exec_time::numeric, 2) AS mean_ms,
  rows,
  left(regexp_replace(query, '\s+', ' ', 'g'), 110) AS query_sample
FROM pg_stat_statements
WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
ORDER BY total_exec_time DESC
LIMIT 15;

\echo ''
\echo '=== 2. RBAC Table Queries (User / Role / Permission) in pg_stat_statements ==='
SELECT
  calls,
  round(total_exec_time::numeric, 2) AS total_ms,
  round(mean_exec_time::numeric, 2) AS mean_ms,
  left(regexp_replace(query, '\s+', ' ', 'g'), 110) AS query_sample
FROM pg_stat_statements
WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
  AND (
    query ILIKE '%FROM "public"."User"%'
    OR query ILIKE '%FROM "public"."Role"%'
    OR query ILIKE '%FROM "public"."Permission"%'
    OR query ILIKE '%FROM "public"."_PermissionToRole"%'
  )
ORDER BY calls DESC
LIMIT 15;

\echo ''
\echo '=== 3. PostgreSQL HOT Updates & Scan Ratios (Key Tables) ==='
SELECT
  relname AS table_name,
  seq_scan,
  idx_scan,
  n_tup_ins,
  n_tup_upd,
  n_tup_hot_upd,
  CASE
    WHEN n_tup_upd > 0 THEN round((n_tup_hot_upd::numeric / n_tup_upd::numeric) * 100, 2)
    ELSE NULL
  END AS hot_ratio_pct,
  n_live_tup,
  n_dead_tup
FROM pg_stat_user_tables
WHERE relname IN ('SKU', 'Product', 'ProductTranslation', '_CategoryToProduct', 'Order', 'Payment', 'CartItem', 'User', 'Role')
ORDER BY relname;

\echo ''
\echo '=== 4. Table & Index Footprints ==='
SELECT
  relname AS table_name,
  pg_size_pretty(pg_relation_size(relid)) AS heap_size,
  pg_size_pretty(pg_indexes_size(relid)) AS index_size,
  pg_size_pretty(pg_total_relation_size(relid)) AS total_size
FROM pg_catalog.pg_statio_user_tables
WHERE relname IN ('Product', 'SKU', 'ProductTranslation', '_CategoryToProduct', 'Order', 'Payment', 'CartItem')
ORDER BY pg_total_relation_size(relid) DESC;
