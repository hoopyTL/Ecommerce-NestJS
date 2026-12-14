# Performance & Load Benchmark Suite (`perf/`)

Reproducible PostgreSQL 16 + Redis 7 + `k6` Open-Model (`constant-arrival-rate`) benchmark harness for `Ecommerce-API-NestJS`.

## Guardrails & Measurement Discipline

- **Zero production backdoors:** `AppThrottlerGuard` (`100 req / 60s / IP`) and `AccessTokenGuard` remain 100% enabled. `k6` rotates `X-Forwarded-For` across RFC 5737 TEST-NET ranges (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`, 750 IPs) with `TRUST_PROXY=1`.
- **Production build only:** Never benchmark against `npm run start:dev` (development enables Prisma `'query'` stdout logging and `pino-pretty`). Always run `npm run build && NODE_ENV=production LOG_LEVEL=warn npm run start:prod` (use `LOG_LEVEL=info` when running a Redis Chaos Test so `ResilientRedisRunner` recovery logs via `this.logger.log` remain visible).
- **Open Model (`constant-arrival-rate`) & `dropped_iterations == 0`:** Every steady-state scenario enforces `dropped_iterations: ['count==0']` to avoid Coordinated Omission.
- **Honest RBAC metrics:** `redis-cli INFO stats` measures **Redis Global Keyspace Hit Ratio** (`delta_hits / (delta_hits + delta_misses) * 100`) because Redis is shared with `RedisThrottlerStorage` and BullMQ. RBAC caching effectiveness is verified directly through **% reduction in queries to `"User"`, `"Role"`, and `"Permission"` in `pg_stat_statements`** and **Protected Endpoint latency** (`GET /api/v1/orders?page=1&limit=1` across 100 dedicated zero-order buyers).
- **Isolated database option:** By default `prisma:seed:perf` writes to `DATABASE_URL` and must be cleaned via `npm run prisma:seed:perf:clean` before running `npm run test:e2e`. To keep a persistent 50k dataset alongside E2E tests, create a separate database (e.g. `ecommerce_perf_db`) on the same `ecommerce_postgres` container and override `DATABASE_URL` when running `prisma migrate deploy`, `seed`, `permissions:sync`, `seed:perf`, and `start:prod`.
- **Current scope note:** The 50k dataset scales `Product` (50k), `SKU` (100k), `ProductTranslation` (100k), and `_CategoryToProduct` (100k) with calibrated Zipf skew (~40% in Top-2 sellers/categories/brands). Historical 50k `Order` records are not seeded in this suite.

## Quick Runbook

```bash
# 1. Recreate postgres container with pg_stat_statements (preserves postgres_data volume)
docker compose up -d postgres
npm run perf:pg:init

# 2. Seed 50k Zipf catalog + 10 sellers + 100 RBAC buyers + 200 Flash buyers + 1 Cart buyer (~60 items)
npm run prisma:seed:perf

# 3. Prepare gitignored k6 runtime fixtures (re-run before every Flash Sale repeat)
npm run perf:k6:prepare

# 4. Build and start production API (Terminal 1)
npm run build
NODE_ENV=production LOG_LEVEL=warn npm run start:prod

# 5. Optional resource CSV sampler (Terminal 2, Ctrl+C to stop cleanly)
bash perf/scripts/capture-stats.sh --interval 1 --output perf/results/run.csv

# 6. SQL EXPLAIN (ANALYZE, BUFFERS) & pg_stat_statements audit
docker exec -i ecommerce_postgres psql -U postgres -d ecommerce_db < perf/sql/01-explain-catalog-and-orders.sql
docker exec -i ecommerce_postgres psql -U postgres -d ecommerce_db < perf/sql/02-pg-stat-top-and-hot-audit.sql

# 7. Run the 3 core k6 Open-Model scenarios (3 runs each, record median)
k6 run perf/k6/rbac-throughput.js
k6 run perf/k6/flash-sale-overselling.js && npm run perf:k6:verify-flash-sale
k6 run perf/k6/catalog-filter-sort.js

# 8. Apples-to-apples RBAC Before (386f268) vs After (HEAD) via temporary git worktree
git worktree add /tmp/ecom-pre-rbac 386f268
# Build and start /tmp/ecom-pre-rbac with the exact same REDIS_URL, run k6 rbac-throughput.js, then:
git worktree remove /tmp/ecom-pre-rbac

# 9. Always clean perf data before running npm run test:e2e
npm run prisma:seed:perf:clean
```

## Result Templates (3-Run Median)

See [BENCHMARK_REPORT.md](./BENCHMARK_REPORT.md) for the recorded hardware, Git SHA, Before/After EXPLAIN plans, RBAC SQL reduction, Flash Sale oversell & HOT Update verification, and catalog k6 latencies.
