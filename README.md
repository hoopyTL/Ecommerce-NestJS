# Ecommerce API NestJS

A production-oriented Multi-vendor E-commerce REST API built with **NestJS 11**, **TypeScript 5.7**, **PostgreSQL 16**, **Redis 7 (BullMQ)**, **Prisma ORM 6**, and **Zod (`nestjs-zod` v5)**.

Designed around real-world multi-tenant commerce constraints: dynamic database-backed RBAC, atomic multi-shop checkout with deadlock-free stock control, immutable order snapshots, idempotent SePay QR payment webhook reconciliation, and delayed payment expiration via BullMQ.

| Metric | Verified Baseline |
| --- | --- |
| **Modules & Routes** | 16 feature modules · **55** dynamic RBAC routes (auto-synced via CLI) |
| **Database Schema** | 24 Prisma models · 6 enums · **9** PostgreSQL Partial Unique Indexes |
| **Unit Tests** | **36** suites · **524** passing tests (Jest) |
| **End-to-End Tests** | **14** suites · **128** passing tests against live PostgreSQL 16 + Redis 7 (`0` open handles) |
| **Concurrency Coverage** | **16** real `Promise.all` concurrency E2E test cases across Product, Cart, Order, Payment & Rate Limiter (oversell, AB-BA deadlock, webhook storms, cross-actor cancellation, atomic Lua rate limiting) |

---

## System Architecture

Every HTTP request flows through a strict layered pipeline (`Controller -> Service -> Repository -> Prisma`) governed by global NestJS guards, validation pipes, serialization interceptors, and a standardized exception filter.

```mermaid
flowchart TB
    Client["Web / Mobile Client / Swagger"] --> MW["Express (trust proxy) + Helmet (CORP) + CORS + Prefix /api/v1"]
    SePay["Payment Gateway (SePay Webhook)"] --> MW

    MW --> I18n["I18nModule (?lang= -> Accept-Language -> en)"]
    I18n --> Throttle["AppThrottlerGuard (Redis Lua + Bounded In-Memory Fallback)"]
    Throttle --> Auth{"Auth & Access Guard"}
    Auth -- "RBAC / JWT" --> Guard1["AccessTokenGuard (Live PostgreSQL RBAC)"]
    Auth -- "Webhook @IsPublic()" --> Guard2["PaymentAPIKeyGuard (SHA-256 + timingSafeEqual)"]

    Guard1 --> Pipe["Global ZodValidationPipe"]
    Guard2 --> Pipe
    Pipe --> App["Controller -> Service -> Repository"]

    App <--> PG[("PostgreSQL 16\nPrisma 6 · $transaction · Row/Advisory Locks")]
    App -. "Post-commit best-effort\n(fail-fast Producer)" .-> Redis[("Redis 7 + BullMQ\nDelayed Expiry Queue")]
    Redis --> Worker["PaymentConsumer Worker\n(enableOfflineQueue: true)"]
    Worker --> PG
    App <--> Ext["Resend · Google OAuth · AWS S3 (or Local Disk)"]

    App -- "Success" --> Ser["ZodSerializerInterceptor -> TransformInterceptor / @SkipTransform()"]
    App -- "Error" --> Filter["HttpExceptionFilter (Normalized Error.<Key>)"]
```

---

## Key Engineering Highlights

- **Concurrency & Deadlock Prevention:**
  - Unified `pg_advisory_xact_lock` per `userId` serializes Cart mutations (`POST`/`PUT`/`POST /cart/delete`) and multi-shop Checkout without race conditions.
  - Multi-SKU checkout sorts SKUs deterministically (`skuId ASC`), performs atomic conditional stock decrements (`WHERE stock >= qty`), and rolls back the entire transaction on any stock shortage.
  - A single shared lock hierarchy (`Payment FOR UPDATE -> Orders ORDER BY id ASC FOR UPDATE -> SKU skuId ASC`) in `SharedPaymentRepository` eliminates AB-BA deadlocks across Buyer cancellation, Admin cancellation, SePay webhook processing, BullMQ Worker expiry, and Sweeper cleanup with zero circular dependencies (`0` `forwardRef`).
- **Payment Webhook Integrity & Post-Commit Queue Resilience:**
  - Constant-time API key verification (`PaymentAPIKeyGuard`) hashes both secrets with SHA-256 to fixed 32-byte digests before `crypto.timingSafeEqual`, preventing timing attacks, length oracles, and `RangeError` `500` crashes.
  - Atomic webhook deduplication via PostgreSQL Partial Unique Index `("gateway", "externalId") WHERE "externalId" IS NOT NULL` (`P2002 -> ALREADY_PROCESSED`), while keeping `referenceNumber` non-unique (`"" -> null`).
  - Forward-compatible webhook ingestion captures raw JSON (`req.body`) for audit logging before Zod strips unknown fields, enforces Strict Expiry inside the locked transaction, and returns Always-ACK raw JSON (`{"success": true, "status": "...", "message": "..."}`) via `@SkipTransform()` for deterministic business outcomes while rolling back and returning `5xx` on transient infrastructure errors.
  - Post-commit best-effort job scheduling keeps all database transactions pure PostgreSQL and enqueues/removes BullMQ delayed expiration jobs after commit (recommended **15 minutes / `900000` ms** in production; configurable via `PAYMENT_EXPIRE_MS`) using separated connection policies (fail-fast `enableOfflineQueue: false` + `2000ms` timeout guard + atomic Lua `queue.remove` on Producer; durable `enableOfflineQueue: true` + `moveToDelayed` + `DelayedError` on Worker), backed by a PostgreSQL `NOW()` Sweeper.
- **Security, Rate Limiting & Multi-Tenant Isolation:**
  - Global Per-IP rate limiting (`AppThrottlerGuard` registered before `AccessTokenGuard`) backed by `RedisThrottlerStorage` running an atomic Redis Lua script (`INCR` + conditional `PEXPIRE` + `blockDuration`), `250ms` timeout protection, `2_000ms` cooldown with single-flight recovery probing, bounded in-memory fallback (`10_000` keys), IPv4-mapped IPv6 normalization (`::ffff:`), configurable Express `TRUST_PROXY`, normalized `429 Error.TooManyRequests` + `Retry-After` headers, tiered per-route limits (`5–20/min` on Auth/Profile/Media, `100/min` default), and `@SkipThrottle()` exemptions for `/health`, `/payment/receiver`, and `/media/static/:filename`.
  - Real-time RBAC checks `(path, method)` against live `User`, `Role`, and `Permission` records in PostgreSQL; sensitive administrative operations verify `isAdmin` directly from DB to defeat stale JWTs.
  - Anti-enumeration `404` responses protect private resources across Orders, Cart, and Payment sessions (including `shopId = null` orphan orders).
  - Refresh Token Rotation bound to `Device`, 2FA TOTP (`otpauth`), Google OAuth 2.0, and transactional refresh-token revocation on password change, deactivation, or soft-delete.
- **Query Performance & Schema Design:**
  - Immutable `ProductSKUSnapshot` records decouple historical orders and payment totals from live catalog edits (`0` N+1 queries; fixed 3 SQL reads on Order/Payment detail endpoints).
  - Composite B-tree indexes engineered following ESR and Most-Selective-First rules (verified with `EXPLAIN`), plus 9 Partial Unique Indexes supporting soft-delete reuse and webhook idempotency.

---

## Implemented Modules & API Surface

All REST routes are served under `/api/v1` with Swagger UI at `/docs` and OpenAPI 3.0 JSON at `/docs-json`.

| Module | Route Prefix | Auth / Access Model | Core Capabilities |
| --- | --- | --- | --- |
| **Health** | `/health` | 1 `@IsPublic()` | Application liveness probe. |
| **Auth** | `/auth` | 7 `@IsPublic()`, 3 `@SkipPermission()` | Email OTP registration, Device-bound JWT login & Refresh Token Rotation, Google OAuth 2.0, password recovery, 2FA TOTP. |
| **Profile** | `/profile` | 3 `@SkipPermission()` | Self-service profile read/update and password change with active-account checks. |
| **Users** | `/users` | 5 RBAC (`USERS`) | Live-DB Admin hierarchy enforcement, self-modification guard, atomic token revocation. |
| **Roles & Permissions** | `/roles`, `/permissions` | 10 RBAC (`ROLES`, `PERMISSIONS`) | Dynamic RBAC catalog management with base-role protection (`ADMIN`, `CLIENT`, `SELLER`). |
| **Languages** | `/languages` | 5 RBAC (`LANGUAGES`) | Natural-key language catalog (`en`, `vi`) powering `nestjs-i18n` (`?lang=`, `Accept-Language`, `all`). |
| **Media** | `/media` | 2 `@SkipPermission()`, 1 `@IsPublic()` | Multi-image upload (max 5 x 5 MB), AWS S3 with local disk fallback (`upload/`), 60s presigned PUT URLs, path-traversal protection. |
| **Brands & Translations** | `/brands`, `/brand-translations` | 2 `@IsPublic()`, 7 RBAC | Multilingual brand catalog and transactional cascade soft-delete. |
| **Categories & Translations** | `/categories`, `/category-translations` | 2 `@IsPublic()`, 7 RBAC | 2-level category hierarchy with depth guards and 4-step transactional cascade soft-delete. |
| **Products, SKUs & Translations** | `/products`, `/manage-product/products`, `/product-translations` | 2 `@IsPublic()`, 9 RBAC | Multilingual storefront filtering/sorting, OOM-guarded variant-to-SKU validation, `FOR UPDATE` 3-way SKU sync preserving `sku.id`, 3-step cascade soft-delete, cross-shop hijack protection. |
| **Cart** | `/cart` | 4 RBAC (`CART`) | 2-step shop-grouped pagination (0 N+1), `pg_advisory_xact_lock` concurrency safety, self-purchase block, same-product SKU switching with atomic auto-merge, bulk delete. |
| **Orders & Manage Orders** | `/orders`, `/manage-orders` | 7 RBAC (`ORDERS`: 4, `MANAGE-ORDERS`: 3) | Atomic multi-shop checkout, frozen `ProductSKUSnapshot`, synchronized session cancellation on `PENDING_PAYMENT`, strict seller/admin order lifecycle state machine. |
| **Payments & SePay Webhook** | `/payment` | 1 RBAC (`PAYMENT`), 1 `@IsPublic()` + API Key | QR payment session detail (`GET /:paymentId`), SePay Always-ACK webhook reconciliation (`POST /receiver`), Redis/BullMQ delayed expiry (15m production TTL, configurable via env) & PostgreSQL `NOW()` sweeper. |

### Roadmap

- **Product Reviews & Media:** Verified `DELIVERED`-order reviews (`@@unique([orderId, productId])`) with single-edit enforcement and media attachments.
- **Realtime WebSocket & Chat:** JWT-authenticated Socket.IO gateways for instant QR payment status notifications (`buyerUserId` hook ready) and 1-to-1 Buyer-Seller messaging.
- **Scheduled Maintenance Jobs:** Cron triggers for the expired-payment sweeper and expired OTP/refresh-token cleanup.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Framework & Language** | NestJS 11, Node.js, TypeScript 5.7 |
| **Database & ORM** | PostgreSQL 16 (Docker Compose), Prisma ORM 6, `prisma-json-types-generator` |
| **Queue & Messaging** | Redis 7 (`redis:7-alpine` with AOF persistence), BullMQ (`@nestjs/bullmq` v11, `bullmq`, `ioredis`) |
| **Validation & OpenAPI** | Zod, `nestjs-zod` v5 (`cleanupOpenApiDoc`), `@nestjs/swagger` v11 |
| **Auth & Security** | `@nestjs/jwt` v11, `@nestjs/throttler` v6, `bcrypt`, `otpauth` (TOTP), `googleapis` (OAuth 2.0), `helmet` |
| **External Services** | Resend (transactional OTP email), AWS S3 SDK v3 (with local disk fallback) |
| **Internationalization** | `nestjs-i18n` (database translations + normalized `Error.<Key>` contract) |
| **Testing & Tooling** | Jest, Supertest, ESLint v9, Prettier |

---

## Project Structure

```text
Ecommerce-API-NestJS/
├── docker-compose.yml              # Local PostgreSQL 16 + Redis 7 (AOF enabled)
├── .env.example                    # Environment configuration template
├── prisma/
│   ├── schema.prisma               # 24 models and 6 enums
│   ├── migrations/                 # SQL migrations (including 9 Partial Unique Indexes)
│   ├── seed.ts                     # System seed: base roles (ADMIN, CLIENT, SELLER), Admin, en/vi languages
│   ├── seed-dev.ts                 # Idempotent non-production catalog seed CLI (supports --reset)
│   └── seeds/                      # Seed fixtures, Zod/SKU validator, and scoped reset engine
├── scripts/
│   └── sync-permissions.ts         # CLI scanner syncing protected routes into Permission & ADMIN role
├── src/
│   ├── main.ts                     # Bootstrap: Helmet, CORS, Global Prefix, Swagger, Shutdown Hooks
│   ├── app.module.ts               # Root module: I18n, BullMQ, Global Pipe/Interceptors/Filter/Guard
│   ├── app.controller.ts           # Health endpoint (GET /api/v1/health)
│   ├── common/                     # HTTP layer: decorators, guards, exception filter, transform interceptor
│   ├── i18n/                       # Localization dictionaries (en, vi)
│   ├── shared/                     # Global SharedModule: env/redis config, constants, DTOs, shared repos & services
│   └── modules/                    # Domain feature modules
│       ├── auth/
│       ├── brand/
│       ├── brand-translation/
│       ├── cart/
│       ├── category/
│       ├── category-translation/
│       ├── languages/
│       ├── media/
│       ├── order/
│       ├── payment/
│       ├── permissions/
│       ├── product/
│       ├── product-translation/
│       ├── profile/
│       ├── roles/
│       └── user/
└── test/                           # End-to-End test suites (Supertest against live PostgreSQL + Redis)
```

---

## Quick Start

### 1. Prerequisites

- **Node.js** `>= 20.x` (recommended `v22` or `v24 LTS`)
- **npm** `>= 10.x`
- **Docker** and **Docker Compose**

### 2. Setup & Run Locally

```bash
# 1. Clone and install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env

# 3. Start PostgreSQL 16 and Redis 7 containers
docker compose up -d

# 4. Generate Prisma Client, apply migrations, seed system/dev data, and sync 55 RBAC permissions
npm run prisma:generate
npm run db:setup:dev

# 5. Start the development server
npm run start:dev
```

Once running:

- **Health Check:** `http://localhost:3000/api/v1/health`
- **Swagger UI:** `http://localhost:3000/docs`
- **OpenAPI JSON:** `http://localhost:3000/docs-json`

### 3. Pre-seeded Development Accounts

Generated by `npm run prisma:seed:dev` (blocked when `NODE_ENV=production`; default password `Dev@123456`):

| Role | Email | Status | Purpose |
| --- | --- | --- | --- |
| `SELLER` | `seller1@dev.ecommerce.local` | `ACTIVE` | Shop 1 (`TechNova Official`), owns 7 products + 9 product-management permissions |
| `SELLER` | `seller2@dev.ecommerce.local` | `ACTIVE` | Shop 2 (`UrbanStyle Studio`), owns 7 products for cross-shop IDOR testing |
| `CLIENT` | `client1@dev.ecommerce.local` | `ACTIVE` | Standard buyer account for storefront, cart, checkout, and payment flows |
| `CLIENT` | `inactive@dev.ecommerce.local` | `INACTIVE` | Verifies `401 Error.UserNotActive` login rejection |

---

## Environment Configuration

Copy [.env.example](.env.example) to `.env`. All variables are validated at startup via Zod (`src/shared/config/env.config.ts`).

### Core & Security

| Variable | Required | Description | Default |
| --- | --- | --- | --- |
| `NODE_ENV` | No | Runtime environment (`development`, `production`, `test`) | `development` |
| `PORT` | No | HTTP server port | `3000` |
| `APP_NAME` | No | Display name in Swagger, emails, and health check | `Ecommerce API NestJS` |
| `API_PREFIX` | No | Global route prefix | `api/v1` |
| `TRUST_PROXY` | No | Express `trust proxy` hop count (`0` to disable when exposed directly; `1` behind a single reverse proxy) | `1` |
| `DATABASE_URL` | **Yes** | PostgreSQL connection URL for Prisma | — |
| `ACCESS_TOKEN_SECRET` | **Yes** | JWT Access Token signing secret (`>= 16` chars) | — |
| `ACCESS_TOKEN_EXPIRES_IN` | No | Access Token TTL | `15m` |
| `REFRESH_TOKEN_SECRET` | **Yes** | JWT Refresh Token signing secret (`>= 16` chars) | — |
| `REFRESH_TOKEN_EXPIRES_IN` | No | Refresh Token TTL | `7d` |
| `OTP_EXPIRES_IN` | No | Email OTP expiration window | `5m` |
| `PREFIX_STATIC_ENDPOINT` | No | Base URL for locally served static media | `http://localhost:3000/api/v1/media/static` |

### Infrastructure, Payment & Seed

| Variable | Description | Default |
| --- | --- | --- |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT` | PostgreSQL container configuration in [docker-compose.yml](docker-compose.yml) | `postgres` / `postgres` / `ecommerce_db` / `5432` |
| `REDIS_PORT`, `REDIS_URL` | Redis 7 container port and BullMQ connection URL (`redis://` or `rediss://`; empty string gracefully disables queue workers) | `6379` / `redis://localhost:6379` |
| `PAYMENT_API_KEY`, `PAYMENT_CODE_PREFIX`, `PAYMENT_EXPIRE_MS` | SePay webhook secret (`>= 16` chars; returns `503` when empty), QR transfer code prefix, and payment expiration TTL in ms | `""` / `DH` / `86400000` (24h dev/test default; set `900000` for 15m in production) |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_PHONE_NUMBER` | Default Admin account created by [prisma/seed.ts](prisma/seed.ts) | `Admin` / `admin@ecommerce.local` / `Admin@123456` / `0900000000` |
| `DEV_SEED_PASSWORD` | Shared password for dev accounts created by [prisma/seed-dev.ts](prisma/seed-dev.ts) | `Dev@123456` |

### Optional Integrations (Local Fallbacks Built In)

| Variables | Fallback Behavior When Unset |
| --- | --- |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Logs OTP codes to the server console instead of calling the Resend API. |
| `S3_BUCKET_NAME`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | Stores uploaded images locally in `upload/`; presigned PUT endpoint returns `503 Error.S3NotConfigured`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GOOGLE_CLIENT_REDIRECT_URI` | Required only when testing the Google OAuth 2.0 redirect flow. |

---

## Testing & Verification

```bash
# Static checks & production build
npm run format:check
npm run lint
npm run build

# Unit tests (36 suites / 524 tests)
npm test

# End-to-End tests against live PostgreSQL 16 + Redis 7 (14 suites / 128 tests)
npm run test:e2e

# Verify zero leaked handles on BullMQ / RedisThrottlerStorage / Prisma shutdown
npm run test:e2e -- --detectOpenHandles

# Preview RBAC route synchronization without mutating the database
npm run permissions:sync -- --dry-run
```

---

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run start:dev` | Start NestJS in watch mode |
| `npm run build` | Compile TypeScript into `dist/` |
| `npm run start:prod` | Run compiled production build (`node dist/src/main`) |
| `npm run format` | Format `src/`, `test/`, `scripts/`, and `prisma/` with Prettier |
| `npm run format:check` | Verify Prettier formatting without modifying files |
| `npm run lint` | Run ESLint with auto-fix across the codebase |
| `npm test` | Run Jest unit test suites |
| `npm run test:cov` | Run unit tests with coverage report |
| `npm run test:e2e` | Run Supertest E2E suites sequentially (`maxWorkers: 1`) |
| `npm run prisma:generate` | Generate Prisma Client from [prisma/schema.prisma](prisma/schema.prisma) |
| `npm run prisma:migrate` | Create and apply PostgreSQL migrations (`prisma migrate dev`) |
| `npm run prisma:seed` | Run idempotent system seed (base roles, Admin, `en`/`vi` languages) |
| `npm run prisma:seed:dev` | Seed idempotent development catalog (non-production only) |
| `npm run prisma:seed:dev:reset` | Reset dev-seeded records safely (preserving manual data) and re-seed |
| `npm run db:setup:dev` | Run `prisma:migrate` -> `prisma:seed` -> `permissions:sync` -> `prisma:seed:dev` |
| `npm run prisma:studio` | Open Prisma Studio database browser |
| `npm run permissions:sync` | Sync protected controller routes to `Permission` table and attach to `ADMIN` |
