# Benchmark Report — 50k Zipf Catalog, Two-Tier RBAC Cache & Flash Sale Concurrency

## Test Environment

- **Hardware:** Apple M1 Pro, 32 GiB RAM, macOS 26.5.1
- **Runtime:** Node.js `v24.13.0`, NestJS 11 (`NODE_ENV=production LOG_LEVEL=warn node dist/src/main`), `k6 v2.1.0`
- **Services:** Docker `postgres:16-alpine` (`shared_preload_libraries=pg_stat_statements`), `redis:7-alpine` (`--appendonly yes`)
- **Dataset (`prisma/seed-perf.ts`, seed `20261214`, ingested in `11.70s`):** `50,000` `Product`, `100,000` `SKU`, `100,000` `ProductTranslation` (`en`+`vi`), `100,000` `_CategoryToProduct` links with calibrated Zipf skew (Top-2 sellers/categories/brands = `~40%`; exponents `0.6801` / `0.8910` / `0.9599`), `10` Perf Sellers, `100` zero-order RBAC Buyers, `200` Flash Sale Buyers, `1` Cart Buyer (`60` items across `10` shops)
- **Git Reference:** Base `2123abb` (with RBAC Before measured on `386f268` via temporary worktree using identical Redis-backed rate limiting)
- **Guard Integrity:** Zero bypasses in `src/`. `TRUST_PROXY=1` and `AppThrottlerGuard` (`100 req/60s/IP`) stayed enabled; `k6` rotated `X-Forwarded-For` across RFC 5737 TEST-NET IPs. All steady-state runs used Open-Model `constant-arrival-rate` with `dropped_iterations == 0`.

## 1. Catalog, Cart & Order SQL (`EXPLAIN (ANALYZE, BUFFERS)`)

Migration `20261214112000_add_catalog_and_order_perf_indexes` followed by `VACUUM ANALYZE`:

| Query (50k Products / 100k SKUs / 100k Translations) | Before Plan | Before Time | Before Buffers | After Plan | After Time | After Buffers | Speedup |
| --- | --- | ---: | ---: | --- | ---: | ---: | ---: |
| **1A.** Default storefront (`OFFSET 0`, `createdAt DESC`) | `Seq Scan` + `Sort` | `14.54 ms` | `1,794` | `Index Scan` (`Product_active_published_createdAt_id_idx`) | `0.11 ms` | `13` | **137x** |
| **1B-HOT.** Hot Zipf brand + price range + `basePrice ASC` | `Seq Scan` + `Sort` | `8.20 ms` | `1,791` | `Index Scan` (`Product_brandId_basePrice_id_idx`) | `0.13 ms` | `24` | **62.6x** |
| **1B-COLD.** Cold brand + price range + `basePrice ASC` | `Seq Scan` + `Sort` | `6.71 ms` | `1,788` | `Index Scan` (`Product_brandId_basePrice_id_idx`) | `0.15 ms` | `28` | **46.3x** |
| **1C.** Hot Zipf category + `basePrice ASC` | `Hash Semi Join` + `Seq Scan` | `17.45 ms` | `2,271` | `Nested Loop Semi Join` (`Product_basePrice_id_idx` + `_CategoryToProduct_AB_pkey`) | `0.50 ms` | `253` | **34.9x** |
| **1D.** Deep offset (`OFFSET 20000` vs `OFFSET 0`) | `Seq Scan` + `Sort (3.8 MB)` | `23.87 ms` | `1,788` | `Index Scan` (walks `20,020` index entries) | `12.01 ms` | `21,227` | **2.0x** |
| **2.** Multilingual `ILIKE '%Titanium%'` (`Product` + `Translation`) | `Bitmap Heap` + `Seq Scan` (100k) | `175.88 ms` | `4,249` | `Index Scan` + `Bitmap Index Scan` (`ProductTranslation_name_trgm_idx`) | `6.96 ms` | `2,160` | **25.3x** |
| **3A.** Manage orders (`shopId`, `status`, `createdAt DESC`) | `Seq Scan` + `Sort` | `0.02 ms` (0 rows) | `0` | `Index Scan` (`Order_shopId_status_createdAt_id_idx`, 50 rows, 0 `Sort`) | `0.05 ms` | `6` | No `Sort` |
| **4A/4B/4C.** `GET /cart` (`CartRepo.list`, 60 items / 10 shops) | `Merge Join` + PK scans | `0.18 / 0.21 / 0.43 ms` | `191 / 191 / 382` | `Index Only Scan` (`CartItem_userId_skuId_key`) + PK scans | `0.18 ms` (4A) | `191` | Already `O(cart)` |

**Pagination Trade-off Observed (`1D`):** Even with `Product_active_published_createdAt_id_idx`, `OFFSET 20000` still scans `20,020` entries (`12.01 ms`, `21,227` buffers vs `0.11 ms`, `13` buffers at `OFFSET 0`), illustrating why deep catalog browsing eventually requires keyset/cursor pagination.

## 2. Catalog `k6` Open-Model Load (`GET /api/v1/products`, `40 req/s` steady)

Warm-up `5s` (`30 req/s`) + steady `20s` (`40 req/s`), `951` total requests, `0%` errors, `0` `429`, `0` `dropped_iterations`:

| Metric / Query Mix | Before P50 | Before P95 | Before Max | After P50 | After P95 | After P99 | After Max | P95 Delta |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Overall `http_req_duration`** | `12.48 ms` | `101.88 ms` | `344.21 ms` | `8.31 ms` | `53.61 ms` | `71.89 ms` | `101.74 ms` | **-47.4%** |
| `default_storefront` (30%) | `11.20 ms` | `13.63 ms` | `150.39 ms` | `6.45 ms` | `12.17 ms` | `66.84 ms` | `101.74 ms` | -10.7% |
| `hot_category_price` (25%) | `13.60 ms` | `16.42 ms` | `49.08 ms` | `9.42 ms` | `16.53 ms` | `26.45 ms` | `48.35 ms` | +0.7% |
| `brand_price_range` (20%) | `12.51 ms` | `14.08 ms` | `18.34 ms` | `6.40 ms` | `10.84 ms` | `14.89 ms` | `18.54 ms` | **-23.0%** |
| `multilingual_search` (15%) | `97.97 ms` | `146.24 ms` | `344.21 ms` | `50.80 ms` | `65.94 ms` | `87.38 ms` | `95.96 ms` | **-54.9%** |
| `cold_filter_page5` (10%) | `11.35 ms` | `18.73 ms` | `248.55 ms` | `6.62 ms` | `12.02 ms` | `16.57 ms` | `22.13 ms` | **-35.8%** |

- **PostgreSQL Container CPU (`capture-stats.sh`, `1s` CSV):** dropped from `159%–178%` (Before) to `35%–65%` (After) at identical `40 req/s`; peak active `k6` VUs dropped from `7` to `1`.
- **Why endpoint P50 is `6–50 ms` while `findMany` is `0.06–6.75 ms`:** `pg_stat_statements` confirms `ProductRepo.list` runs `Promise.all([count, findMany])`. After indexing, `findMany` averages `0.06 ms` (default) and `6.75 ms` (`ILIKE`), while exact `SELECT COUNT(*)` across all matching rows still takes `3.53 ms` (default) and `46.90 ms` (`ILIKE`). Switching to estimated/cached totals or cursor pagination would remove the remaining count ceiling.

## 3. Protected Endpoint RBAC (`386f268` Before vs `HEAD` After)

Endpoint: `GET /api/v1/orders?page=1&limit=1` across `100` dedicated zero-order `PERF_BUYER` JWTs (`5s` warm-up at `60 req/s` + `20s` steady at `150 req/s`, `~3,300` requests, identical Redis `AppThrottlerGuard`, Redis flushed before each run):

| Variant | HTTP P50 | HTTP P95 | HTTP P99 | Max | `dropped_iterations` | RBAC SQL Calls (`pg_stat_statements`) | RBAC SQL Total Time |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Before (`386f268`, Live DB RBAC)** | `5.58 ms` | `10.89 ms` | `28.41 ms` | `135.58 ms` | `0` | `3,299` (`User LEFT JOIN Role/Perm`) | `479.42 ms` |
| **After (`HEAD`, 2-Tier Redis Cache)** | `4.69 ms` | `9.08 ms` | `24.84 ms` | `75.34 ms` | `0` | `106` (`100` User + `2` Role/Perm warm-up, **`0` steady-state**) | `8.95 ms` |
| **Delta** | **-15.9%** | **-16.6%** | **-12.6%** | **-44.4%** | `0` | **-96.8% RBAC SQL calls** | **-98.1% DB time** |

On loopback where PostgreSQL RTT is `~0.15 ms`, end-to-end HTTP latency reflects JWT verification, Redis throttling, and the 2 `Order` queries; the primary operational win is offloading `96.8%` of RBAC SQL traffic (and `100%` during steady-state hits) from PostgreSQL.

## 4. Flash Sale Overselling Stress & PostgreSQL HOT Updates

Scenario: `200` distinct `PERF_BUYER` accounts firing `POST /api/v1/orders` at `100 req/s` (`constant-arrival-rate`) against a single `SKU` (`stock = 50`):

| Check | Observed Result | Expected |
| --- | --- | --- |
| HTTP `201 Created` (orders placed) | `50` | `50` |
| HTTP `400 Error.OutOfStockSKU` | `150` | `150` |
| HTTP `5xx` / `429` / `dropped_iterations` / Deadlocks (`40P01`) | `0` / `0` / `0` / `0` | `0` |
| HTTP latency (`http_req_duration`) | `p50 = 8.21 ms`, `p95 = 53.33 ms`, `max = 130.35 ms` | — |
| DB Post-Audit (`verify-flash-sale.ts`) | `SKU.stock = 0`, `orders = 50`, `sold = 50`, `oversold = 0` | `0` oversold |
| PostgreSQL HOT Updates on `"SKU"` (`pg_stat_user_tables`) | `2,061 / 2,497` (**`82.54%`** HOT ratio) | Preserved |

## 5. Index Rationale & Honest Limitations

- **Why these indexes:** Partial composite `Product_active_published_createdAt_id_idx` (`INCLUDE ("publishedAt")`) eliminates the full-table sort on storefront reads; `Product_brandId_basePrice_id_idx` and `Product_basePrice_id_idx` cover filtered/sorted catalog queries; partial `pg_trgm` GIN indexes accelerate leading-wildcard `ILIKE` on `Product` and `ProductTranslation`; composite `Order` indexes remove sort nodes for buyer/shop order lists.
- **Why `SKU.stock` is NOT indexed:** `OrderRepo.create` decrements `SKU.stock` (`+ updatedAt`) under heavy contention. Leaving both columns out of every index preserves PostgreSQL Heap-Only Tuple (HOT) updates (`82.54%` observed), avoiding index write amplification during Flash Sales.
- **Storage trade-off:** Index footprint increased on `Product` (`3.9 MB -> 12 MB`) and `ProductTranslation` (`7.0 MB -> 12 MB`) for 50k products / 100k translations; acceptable for a read-heavy catalog.
- **Environment limitations:** All measurements ran on a single Apple M1 Pro host with loopback Docker networking (sub-millisecond TCP RTT), representing a single-node baseline rather than distributed multi-AZ cloud latency. Historical 50k `Order` rows were not seeded; `Order` index gains are verified structurally via `EXPLAIN` (`Index Scan`, zero `Sort`) on the 50 Flash Sale orders rather than a multi-million-order table.
