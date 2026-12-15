# Vendora — Multi-Vendor E-Commerce API (NestJS)

<p>
  <a href="https://github.com/hoopyTL/Ecommerce-NestJS/actions/workflows/ci.yml">
    <img src="https://github.com/hoopyTL/Ecommerce-NestJS/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <img src="https://img.shields.io/static/v1?label=NestJS&message=11&color=E0234E&style=flat&logo=nestjs&logoColor=white" alt="NestJS 11" />
  <img src="https://img.shields.io/static/v1?label=TypeScript&message=5.7&color=3178C6&style=flat&logo=typescript&logoColor=white" alt="TypeScript 5.7" />
  <img src="https://img.shields.io/static/v1?label=PostgreSQL&message=16&color=4169E1&style=flat&logo=postgresql&logoColor=white" alt="PostgreSQL 16" />
  <img src="https://img.shields.io/static/v1?label=Prisma&message=6&color=2D3748&style=flat&logo=prisma&logoColor=white" alt="Prisma 6" />
  <img src="https://img.shields.io/static/v1?label=Redis&message=7&color=DC382D&style=flat&logo=redis&logoColor=white" alt="Redis 7" />
</p>

Multi-vendor e-commerce REST API (**Vendora**) built with NestJS, TypeScript, PostgreSQL, Prisma, Redis, BullMQ, Zod, Pino, and AWS S3. Focuses on real backend edge cases: multi-shop checkout concurrency, deadlock-free inventory deduction, two-tier Redis-cached dynamic RBAC with instant revocation, idempotent SePay QR payment webhook reconciliation, and fault-tolerant Redis rate limiting.

**Implemented:** Auth (email OTP, Google OAuth 2.0, 2FA TOTP, device sessions), dynamic RBAC with route-sync CLI and two-tier Redis caching, multilingual catalog, media uploads (S3 with local fallback), cart, multi-shop orders, SePay QR webhooks with delayed expiry, global Redis rate limiting, structured Pino logging with `X-Request-Id` tracing across HTTP/BullMQ, scheduled maintenance cron jobs, S3-backed demo seed, 50k Zipf SQL/`k6` benchmarks, Docker packaging, Railway deployment config, and GitHub Actions CI. **In progress:** verified product reviews and WebSocket notifications/chat.

## How Core Flows Work

### Concurrency & Inventory Locking
Concurrent cart edits and multi-shop checkouts are serialized per buyer using PostgreSQL transaction-scoped advisory locks, avoiding race conditions without locking unrelated users. Multi-SKU checkout sorts SKUs in ascending ID order and applies conditional stock decrements (`stock >= quantity`), rolling back the entire transaction on any shortage. Buyer cancellation, admin cancellation, webhook confirmation, background expiry, and sweeper cleanup all acquire row locks in one strict direction (`Payment -> Orders ASC -> SKU ASC`) to eliminate AB-BA deadlocks, while frozen SKU snapshots decouple order history from later catalog edits.

### Payments & Async Recovery
Incoming SePay bank-transfer webhooks are verified in constant time using SHA-256 fixed-length digests and deduplicated atomically by a PostgreSQL partial unique index on `(gateway, externalId)`. Deterministic business outcomes return an Always-ACK `200` raw JSON payload to stop gateway retry storms, whereas transient database failures roll back and return `5xx` so the gateway retries safely. Delayed expiration jobs are scheduled in BullMQ after database commit using split Redis connection policies (fail-fast producer vs durable worker), backed by a PostgreSQL `NOW()` sweeper if Redis is unavailable.

### Rate Limiting & Graceful Degradation
Per-IP rate limiting runs before JWT authentication so abusive traffic is rejected before signature verification or RBAC queries. Express `TRUST_PROXY` requires an explicit hop count (`0`, `1`, or `N`) so clients cannot bypass limits by spoofing `X-Forwarded-For`, while IPv4-mapped IPv6 addresses are normalized to share one bucket. Redis executes an atomic Lua fixed-window script with block-duration support under a `250ms` timeout; on Redis errors or timeouts, a `2s` cooldown circuit breaker with single-flight recovery probing falls back to a bounded in-memory map (`10,000` keys) while exempting health probes, payment webhooks, and static assets.

### Dynamic RBAC, Two-Tier Caching & Data Integrity
Protected controller routes are scanned from NestJS metadata and synchronized into PostgreSQL permissions via CLI. Every protected request checks live authority without trusting JWT `roleId`, backed by a two-tier Redis cache (`rbac:user:{userId}` 60s + `rbac:role:{roleId}` 300s) with negative caching, post-commit invalidation on User/Role/Permission/CLI mutations, and a circuit-breaker fallback to PostgreSQL so revocations take effect immediately. Private cross-tenant lookups return `404` rather than `403` to prevent resource enumeration, and soft-deleted records use PostgreSQL partial unique indexes (`WHERE "deletedAt" IS NULL`) so natural keys can be cleanly reused.

## Request Pipeline

```mermaid
flowchart TB
    Client["Client / Swagger"] --> MW["Express (TRUST_PROXY) + Helmet + CORS + /api/v1"]
    Gateway["SePay Webhook"] --> MW

    MW --> I18n["i18n Resolution (?lang= -> Accept-Language -> en)"]
    I18n --> SkipCheck{"Exempt Route?\n/health · /payment/receiver · /media/static/*"}
    SkipCheck -- "No" --> RL["Global Rate Limiter\n(Per-IP, runs before Auth)"]
    RL <--> RLRedis[("Redis 7 Atomic Lua\n250ms timeout -> 2s cooldown\n-> bounded RAM fallback")]
    RL -- "Limit exceeded (429)" --> Filter["Global Exception Filter\n(Normalized Error.<Key>)"]
    RL -- "Allowed" --> AuthGuard["AccessTokenGuard\n(JWT + 2-Tier Redis RBAC -> PG Fallback)"]
    SkipCheck -- "Yes" --> AuthGuard

    AuthGuard -- "Webhook route" --> ApiKeyGuard["PaymentAPIKeyGuard\n(SHA-256 constant-time)"]
    AuthGuard -- "Authorized / Public" --> Pipe["Global Zod Validation Pipe"]
    ApiKeyGuard --> Pipe

    Pipe --> App["Controller -> Service -> Repository"]
    App <--> PG[("PostgreSQL 16\nPrisma + $transaction + Locks")]
    App -. "Post-commit delayed expiry\n(fail-fast Producer)" .-> Queue[("Redis 7 + BullMQ")]
    Queue --> Worker["Expiry Worker (durable) -> PG"]
    App <--> Ext["Resend · Google OAuth · AWS S3 (or Local Disk)"]

    App -- "Success" --> Out["Zod Serializer -> Response Envelope (skipped on webhook)"]
    App -- "Error" --> Filter
```

## API Modules & Contract

All endpoints are served under `/api/v1` with Swagger UI at `/docs` and OpenAPI JSON at `/docs-json`.

| Domain | Route Prefix | Auth Model | Scope |
| --- | --- | --- | --- |
| **Health** | `/health`, `/health/ready` | Public | Fast liveness probe and PostgreSQL/Redis readiness probe (rate-limit exempt) |
| **Auth** | `/auth` | Public / Bearer JWT | OTP registration, login, refresh rotation, Google OAuth, password reset, 2FA TOTP |
| **Profile** | `/profile` | Bearer JWT | Self-service profile read/update and password change |
| **Users** | `/users` | Bearer JWT + RBAC | Admin user management, role hierarchy guards, transactional token revocation |
| **Roles & Permissions** | `/roles`, `/permissions` | Bearer JWT + RBAC | Dynamic RBAC catalog CRUD with base-role protection |
| **Languages** | `/languages` | Bearer JWT + RBAC | Language catalog (`en`, `vi`) backing translated entities |
| **Media** | `/media` | Bearer JWT / Public | Multi-image upload (S3 or local disk), 60s presigned PUT URLs, static serving |
| **Brands** | `/brands`, `/brand-translations` | Public / Bearer JWT + RBAC | Multilingual brand catalog and transactional cascade soft-delete |
| **Categories** | `/categories`, `/category-translations` | Public / Bearer JWT + RBAC | 2-level category tree with depth guards and cascade soft-delete |
| **Products & SKUs** | `/products`, `/manage-product/products`, `/product-translations` | Public / Bearer JWT + RBAC | Storefront filtering/sorting, variant-to-SKU sync preserving SKU IDs, shop ownership guards |
| **Cart** | `/cart` | Bearer JWT + RBAC | Shop-grouped pagination, self-purchase block, SKU switch auto-merge, bulk delete |
| **Orders** | `/orders`, `/manage-orders` | Bearer JWT + RBAC | Atomic multi-shop checkout, frozen SKU snapshots, synchronized cancellation, seller/admin lifecycle |
| **Payments & SePay Webhook** | `/payment` | Bearer JWT + RBAC / API Key Header | QR payment session polling (`GET /:paymentId`) and SePay Always-ACK webhook (`POST /receiver`) |

<details>
<summary><strong>API Response & Error Contract</strong></summary>

Standard JSON responses wrap controller output after Zod field stripping (webhooks opt out to return top-level `{ "success": true, "status": "...", "message": "..." }`):

```json
{
  "statusCode": 200,
  "message": "API is healthy",
  "data": {
    "status": "ok",
    "app": "Ecommerce API NestJS",
    "environment": "development",
    "uptime": 42
  },
  "timestamp": "2026-12-14T08:00:00.000Z"
}
```

Errors return normalized `Error.<Key>` codes for client-side translation (`429` responses also include `Retry-After` in seconds):

```json
{
  "statusCode": 429,
  "message": "Error.TooManyRequests",
  "path": "/api/v1/auth/otp",
  "timestamp": "2026-12-14T08:00:00.000Z"
}
```

</details>

## Performance & Reliability

Measured locally against `NODE_ENV=production node dist/src/main` on Apple M1 Pro (32 GiB RAM), Docker PostgreSQL 16 + Redis 7, 50k Zipf-skewed products (100k SKUs, 100k translations), and `k6` Open-Model (`constant-arrival-rate`, `dropped_iterations == 0`, `AppThrottlerGuard` enabled via RFC 5737 `X-Forwarded-For`):

| Benchmark | Before | After | Key Impact |
| --- | --- | --- | --- |
| **Storefront Default Listing** (`EXPLAIN`, 50k rows) | `14.54 ms` (`Seq Scan`, `1,794` buffers) | `0.11 ms` (`Index Scan`, `13` buffers) | **137x faster** SQL |
| **Multilingual `ILIKE` Search** (`EXPLAIN`, 50k + 100k) | `175.88 ms` (`4,249` buffers) | `6.96 ms` (`pg_trgm` GIN) | **25.3x faster** SQL |
| **Catalog Mixed Load** (`k6`, `40 req/s` steady) | `p95 = 101.88 ms`, PG CPU `159–178%` | `p95 = 53.61 ms`, PG CPU `35–65%` | **-47.4% P95**, ~3x lower DB CPU |
| **Protected Endpoint RBAC** (`k6`, `150 req/s`, `386f268` vs `HEAD`) | `3,299` RBAC SQL calls (`479.4 ms`), `p95 = 10.89 ms` | `106` warm-up calls (`8.95 ms`, `0` steady), `p95 = 9.08 ms` | **-96.8% RBAC SQL calls** |
| **Flash Sale Oversell Stress** (`200` buyers -> `50` stock) | — | `50` `201` / `150` `400` / `0` `5xx` / `0` oversold | `82.54%` `SKU` HOT updates |

Full methodology, per-query `EXPLAIN (ANALYZE, BUFFERS)` breakdowns, and honest local-host caveats are documented in [perf/BENCHMARK_REPORT.md](perf/BENCHMARK_REPORT.md).

## Design Trade-offs & Current Limitations

- **Fixed-window rate limiting:** Chosen for minimal Redis memory and single-script simplicity; allows up to a `2x` burst across window boundaries compared to a sliding-window counter.
- **Exact `COUNT(*)` & offset pagination on large catalogs:** Indexed `findMany` runs in `0.06–6.75 ms` on 50k products, but exact `COUNT(*)` (`3.5–46.9 ms`) and deep `OFFSET 20000` (`12.0 ms`) remain linear in matched rows; cursor pagination or cached/estimated totals are recommended beyond 50k rows.
- **Single-instance maintenance cron mutex:** Payment expiry sweeping (`*/5 * * * *`) and hourly expired token cleanup use independent in-memory locks (`numReplicas = 1` in `railway.toml`); horizontal scaling to multiple API replicas should upgrade these locks to PostgreSQL `pg_try_advisory_lock`.
- **Currency storage (`Float` / `INT4`):** Product/snapshot prices currently use `Float` and transaction amounts use `Int` (`INT4`) for MVP speed; production financial workloads should migrate to `BigInt` minor units or `NUMERIC`.
- **Upcoming work:** Verified product reviews and WebSocket notifications/chat.

## Deployment & Live Demo

| Service | Endpoint | Notes |
| --- | --- | --- |
| **Frontend Storefront (Vercel)** | [https://vendora-hoopy.vercel.app](https://vendora-hoopy.vercel.app) | Connected via `VITE_API_URL`; origin whitelisted in `CORS_ORIGINS` |
| **Companion Frontend Repo** | [https://github.com/hoopyTL/Ecommerce-Client](https://github.com/hoopyTL/Ecommerce-Client) | React 19 + TypeScript 5.7 + Vite 6 + Tailwind CSS v4 + TanStack Query v5 |
| **Swagger / OpenAPI** | [https://ecommerce-api-production-2cd0ba6f.up.railway.app/docs](https://ecommerce-api-production-2cd0ba6f.up.railway.app/docs) | Interactive API docs generated via `cleanupOpenApiDoc` |
| **API Health (Readiness)** | [https://ecommerce-api-production-2cd0ba6f.up.railway.app/api/v1/health/ready](https://ecommerce-api-production-2cd0ba6f.up.railway.app/api/v1/health/ready) | Live PostgreSQL & Redis readiness check (`200 OK`) |
| **API Base URL (Railway)** | `https://ecommerce-api-production-2cd0ba6f.up.railway.app/api/v1` | REST prefix for API clients (copy-paste for Postman / `VITE_API_URL`) |

Production builds use the single-stage [Dockerfile](Dockerfile) (`node:22-alpine`, non-root `USER node`) and [railway.toml](railway.toml), which runs idempotent `npx prisma migrate deploy && npm run prisma:seed && npm run permissions:sync` in `preDeployCommand` before starting `npm run start:prod`. Showcase demo data (`npm run prisma:seed:demo -- --confirm-demo`) is run manually once rather than inside `preDeployCommand`. Every push and PR to `main` is verified by [.github/workflows/ci.yml](.github/workflows/ci.yml) (lint, typecheck, build, migrations, RBAC sync, unit & live E2E suites, and `docker build`).

## Quick Start

Requires **Node.js >= 20**, **npm >= 10**, and **Docker / Docker Compose**. External providers (Resend, AWS S3, Google OAuth) have built-in local fallbacks, so no third-party API keys are required to run locally.

```bash
npm install
cp .env.example .env
docker compose up -d
npm run prisma:generate
npm run db:setup:dev
npm run start:dev
```

Endpoints once running: `http://localhost:3000/api/v1/health`, `http://localhost:3000/docs`, `http://localhost:3000/docs-json`.

Pre-seeded local accounts from `npm run prisma:seed:dev` (blocked in `production`; default password `Dev@123456`):
- `seller1@dev.ecommerce.local` / `seller2@dev.ecommerce.local` (`SELLER`, `ACTIVE` — two distinct shops for multi-vendor & cross-shop ownership flows)
- `client1@dev.ecommerce.local` (`CLIENT`, `ACTIVE`) and `inactive@dev.ecommerce.local` (`CLIENT`, `INACTIVE`)

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Runtime & Framework** | NestJS 11, TypeScript 5.7, Express, Helmet |
| **Database & ORM** | PostgreSQL 16 (`docker-compose.yml`), Prisma 6 |
| **Queue, Cache & Rate Limiting** | Redis 7 (`--appendonly yes`), BullMQ (`ioredis`), two-tier RBAC cache, `@nestjs/throttler` with custom Lua storage |
| **Observability & Scheduling** | `nestjs-pino` (structured JSON, redaction, `X-Request-Id` AsyncLocalStorage tracing), `@nestjs/schedule` cron jobs |
| **Validation & OpenAPI** | Zod, `nestjs-zod`, `@nestjs/swagger` |
| **Auth & Integrations** | `@nestjs/jwt`, `bcrypt`, `otpauth` (TOTP), `googleapis` (OAuth 2.0), Resend, AWS S3 SDK v3 |
| **i18n** | `nestjs-i18n` (`?lang=` / `Accept-Language` resolution + dictionaries), PostgreSQL translation tables, and normalized `Error.<Key>` error codes |
| **Testing & Performance** | Jest, Supertest, `k6` (Open-Model), `pg_stat_statements`, ESLint v9, Prettier |

## Testing & Verification

E2E suites execute directly against live Docker PostgreSQL 16 and Redis 7 containers without bypassing guards, covering concurrent stock oversell, AB-BA cancel/webhook deadlocks, duplicate webhook storms, BullMQ delayed expiration, rate-limit bursts, and unreachable-Redis fallback.

> Stop any running `npm run start:dev` or `npm run start:prod` server before executing `npm run test:e2e`, otherwise local workers connected to the same Redis instance will compete for jobs on the `payment` queue.

```bash
npx tsc --noEmit
npm run format:check
npm run lint:check
npm run build
npm test
npm run test:e2e -- --detectOpenHandles
npm run permissions:sync -- --dry-run
```

<details>
<summary><strong>Environment Variables (.env.example)</strong></summary>

Validated at startup via Zod ([env.config.ts](src/shared/config/env.config.ts)).

| Variable | Required | Notes & Default |
| --- | --- | --- |
| `NODE_ENV`, `PORT`, `APP_NAME`, `API_PREFIX` | No | `development`, `3000`, `Ecommerce API NestJS`, `api/v1` |
| `TRUST_PROXY`, `CORS_ORIGINS`, `LOG_LEVEL` | No | `TRUST_PROXY` hop count (default `1`); `CORS_ORIGINS` comma-separated origins (empty = allow all); `LOG_LEVEL` Pino override |
| `DATABASE_URL` | Yes | PostgreSQL connection string for Prisma |
| `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET` | Yes | Signing secrets (`>= 16` chars); TTLs default to `15m` / `7d` |
| `REDIS_PORT`, `REDIS_URL` | No | Default `6379` / `redis://localhost:6379`; empty string disables BullMQ workers and falls back cleanly |
| `PAYMENT_API_KEY`, `PAYMENT_CODE_PREFIX`, `PAYMENT_EXPIRE_MS` | No | Webhook secret (`>= 16` chars, `503` if empty), prefix `DH`, TTL default `900000` (15m) |
| `OTP_EXPIRES_IN`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | No | Default `5m`; empty `RESEND_API_KEY` logs OTPs to console |
| `PREFIX_STATIC_ENDPOINT`, `S3_*` | No | Local static base URL; empty `S3_*` falls back to `upload/` disk storage |
| `GOOGLE_CLIENT_*`, `GOOGLE_REDIRECT_URI` | No | Required only for Google OAuth 2.0 redirect testing |
| `ADMIN_*`, `DEV_SEED_PASSWORD` | No | Initial admin seed credentials (`prisma/seed.ts`) and dev fixture password (`prisma/seed-dev.ts`) |

</details>

<details>
<summary><strong>Available npm Scripts (package.json)</strong></summary>

| Script | Purpose |
| --- | --- |
| `npm run start:dev` / `npm run build` / `npm run start:prod` | Watch dev server, compile to `dist/`, run `node dist/src/main` |
| `npm run format` / `npm run format:check` / `npm run lint` / `npm run lint:check` | Prettier formatting and ESLint auto-fix / strict CI check |
| `npm test` / `npm run test:cov` / `npm run test:e2e` | Unit tests, coverage report, and sequential live-container E2E tests (`maxWorkers: 1`) |
| `npm run prisma:generate` / `npm run prisma:migrate` / `npm run prisma:studio` | Prisma Client codegen, migrations, and DB viewer |
| `npm run prisma:seed` / `prisma:seed:dev` / `prisma:seed:demo` | System seed, dev fixture seed (blocked in `production`), and S3 showcase seed (`-- --confirm-demo`) |
| `npm run prisma:seed:perf` / `prisma:seed:perf:clean` | 50k Zipf benchmark dataset generator and scoped cleanup + `VACUUM ANALYZE` (blocked in `production`) |
| `npm run perf:pg:init` / `perf:k6:prepare` / `perf:k6:verify-flash-sale` | Enable `pg_stat_statements`, prepare `k6` runtime fixtures, and verify Flash Sale DB invariants |
| `npm run permissions:sync` / `npm run db:setup:dev` | Sync controller routes to RBAC permissions; full local migrate + seed + sync bootstrap |

</details>

## License

Distributed under the [MIT License](LICENSE).
