-- Standardized EXPLAIN (ANALYZE, BUFFERS) suite on the 50k Zipf dataset
-- Run via: docker exec -i ecommerce_postgres psql -U postgres -d ecommerce_db < perf/sql/01-explain-catalog-and-orders.sql

\pset pager off
\timing on

-- Resolve deterministic perf fixture IDs dynamically so Before/After runs target identical keys
SELECT id AS hot_brand_id FROM "Brand" WHERE name = '[PERF] Brand 01' AND "deletedAt" IS NULL LIMIT 1 \gset
SELECT id AS cold_brand_id FROM "Brand" WHERE name = '[PERF] Brand 20' AND "deletedAt" IS NULL LIMIT 1 \gset
SELECT id AS hot_cat_id FROM "Category" WHERE name = '[PERF] Category 01' AND "deletedAt" IS NULL LIMIT 1 \gset
SELECT id AS hot_seller_id FROM "User" WHERE email = 'perf-seller-01@perf.ecommerce.local' AND "deletedAt" IS NULL LIMIT 1 \gset
SELECT id AS cart_buyer_id FROM "User" WHERE email = 'perf-cart-buyer@perf.ecommerce.local' AND "deletedAt" IS NULL LIMIT 1 \gset
SELECT id AS sample_buyer_id FROM "User" WHERE email = 'perf-rbac-buyer-001@perf.ecommerce.local' AND "deletedAt" IS NULL LIMIT 1 \gset

\echo '=== Resolved IDs ==='
SELECT
  :hot_brand_id AS hot_brand_id,
  :cold_brand_id AS cold_brand_id,
  :hot_cat_id AS hot_cat_id,
  :hot_seller_id AS hot_seller_id,
  :cart_buyer_id AS cart_buyer_id,
  :sample_buyer_id AS sample_buyer_id;

\echo ''
\echo '=== 1A. Storefront Default Listing (ProductRepo.list, OFFSET 0) ==='
EXPLAIN (ANALYZE, BUFFERS)
SELECT p.id, p.name, p."basePrice", p."createdAt"
FROM "Product" p
WHERE p."deletedAt" IS NULL
  AND p."publishedAt" IS NOT NULL
  AND p."publishedAt" <= NOW()
ORDER BY p."createdAt" DESC, p.id DESC
LIMIT 20 OFFSET 0;

\echo ''
\echo '=== 1B-HOT. Hot Zipf Brand + Price Range + Price Sort (ProductRepo.list) ==='
EXPLAIN (ANALYZE, BUFFERS)
SELECT p.id, p.name, p."basePrice"
FROM "Product" p
WHERE p."deletedAt" IS NULL
  AND p."publishedAt" IS NOT NULL
  AND p."publishedAt" <= NOW()
  AND p."brandId" IN (:hot_brand_id)
  AND p."basePrice" >= 500000
  AND p."basePrice" <= 15000000
ORDER BY p."basePrice" ASC, p.id DESC
LIMIT 20 OFFSET 0;

\echo ''
\echo '=== 1B-COLD. Cold Brand + Price Range + Price Sort (ProductRepo.list) ==='
EXPLAIN (ANALYZE, BUFFERS)
SELECT p.id, p.name, p."basePrice"
FROM "Product" p
WHERE p."deletedAt" IS NULL
  AND p."publishedAt" IS NOT NULL
  AND p."publishedAt" <= NOW()
  AND p."brandId" IN (:cold_brand_id)
  AND p."basePrice" >= 500000
  AND p."basePrice" <= 15000000
ORDER BY p."basePrice" ASC, p.id DESC
LIMIT 20 OFFSET 0;

\echo ''
\echo '=== 1C. Hot Zipf Category + Price Sort (ProductRepo.list) ==='
EXPLAIN (ANALYZE, BUFFERS)
SELECT p.id, p.name, p."basePrice"
FROM "Product" p
WHERE p."deletedAt" IS NULL
  AND p."publishedAt" IS NOT NULL
  AND p."publishedAt" <= NOW()
  AND EXISTS (
    SELECT 1
    FROM "_CategoryToProduct" cp
    INNER JOIN "Category" c ON c.id = cp."A"
    WHERE cp."B" = p.id
      AND cp."A" IN (:hot_cat_id)
      AND c."deletedAt" IS NULL
  )
ORDER BY p."basePrice" ASC, p.id DESC
LIMIT 20 OFFSET 0;

\echo ''
\echo '=== 1D. Deep Offset Pagination (OFFSET 20000 vs OFFSET 0 on ProductRepo.list) ==='
EXPLAIN (ANALYZE, BUFFERS)
SELECT p.id, p.name, p."basePrice", p."createdAt"
FROM "Product" p
WHERE p."deletedAt" IS NULL
  AND p."publishedAt" IS NOT NULL
  AND p."publishedAt" <= NOW()
ORDER BY p."createdAt" DESC, p.id DESC
LIMIT 20 OFFSET 20000;

\echo ''
\echo '=== 2. Multilingual Substring Search ILIKE (Product + ProductTranslation) ==='
EXPLAIN (ANALYZE, BUFFERS)
SELECT p.id, p.name, p."basePrice"
FROM "Product" p
WHERE p."deletedAt" IS NULL
  AND p."publishedAt" IS NOT NULL
  AND p."publishedAt" <= NOW()
  AND (
    p.name ILIKE '%Titanium%'
    OR EXISTS (
      SELECT 1
      FROM "ProductTranslation" pt
      WHERE pt."productId" = p.id
        AND pt."deletedAt" IS NULL
        AND pt.name ILIKE '%Titanium%'
    )
  )
ORDER BY p."createdAt" DESC, p.id DESC
LIMIT 20 OFFSET 0;

\echo ''
\echo '=== 3A. Manage Order List by Shop + Status (OrderRepo.listForManage) ==='
EXPLAIN (ANALYZE, BUFFERS)
SELECT o.id, o.status, o."createdAt"
FROM "Order" o
WHERE o."deletedAt" IS NULL
  AND o."shopId" = :hot_seller_id
  AND o.status = 'PENDING_PAYMENT'
ORDER BY o."createdAt" DESC, o.id DESC
LIMIT 10 OFFSET 0;

\echo ''
\echo '=== 3B. Buyer Order List (OrderRepo.listByUser) ==='
EXPLAIN (ANALYZE, BUFFERS)
SELECT o.id, o.status, o."createdAt"
FROM "Order" o
WHERE o."deletedAt" IS NULL
  AND o."userId" = :sample_buyer_id
ORDER BY o."createdAt" DESC, o.id DESC
LIMIT 10 OFFSET 0;

\echo ''
\echo '=== 4A. GET /cart Step 1a — Shop Count (CartRepo.list on perf-cart-buyer, ~60 items / 10 shops) ==='
EXPLAIN (ANALYZE, BUFFERS)
SELECT COUNT(DISTINCT p."createdById")::int AS "totalItems"
FROM "CartItem" c
INNER JOIN "SKU" s ON s.id = c."skuId"
INNER JOIN "Product" p ON p.id = s."productId"
WHERE c."userId" = :cart_buyer_id
  AND s."deletedAt" IS NULL
  AND p."deletedAt" IS NULL
  AND p."publishedAt" IS NOT NULL
  AND p."publishedAt" <= NOW();

\echo ''
\echo '=== 4B. GET /cart Step 1b — Paginated Shop IDs (CartRepo.list) ==='
EXPLAIN (ANALYZE, BUFFERS)
SELECT p."createdById" AS "shopId"
FROM "CartItem" c
INNER JOIN "SKU" s ON s.id = c."skuId"
INNER JOIN "Product" p ON p.id = s."productId"
WHERE c."userId" = :cart_buyer_id
  AND s."deletedAt" IS NULL
  AND p."deletedAt" IS NULL
  AND p."publishedAt" IS NOT NULL
  AND p."publishedAt" <= NOW()
GROUP BY p."createdById"
ORDER BY MAX(c."updatedAt") DESC, p."createdById" DESC
LIMIT 10 OFFSET 0;

\echo ''
\echo '=== 4C. GET /cart Step 2 — CartItems + SKU + Product + Translation for Shop Page ==='
EXPLAIN (ANALYZE, BUFFERS)
SELECT c.id, c.quantity, s.id AS sku_id, p.id AS product_id, p."createdById" AS shop_id
FROM "CartItem" c
INNER JOIN "SKU" s ON s.id = c."skuId"
INNER JOIN "Product" p ON p.id = s."productId"
WHERE c."userId" = :cart_buyer_id
  AND s."deletedAt" IS NULL
  AND p."deletedAt" IS NULL
  AND p."publishedAt" IS NOT NULL
  AND p."publishedAt" <= NOW()
  AND p."createdById" IN (
    SELECT p2."createdById"
    FROM "CartItem" c2
    INNER JOIN "SKU" s2 ON s2.id = c2."skuId"
    INNER JOIN "Product" p2 ON p2.id = s2."productId"
    WHERE c2."userId" = :cart_buyer_id
      AND s2."deletedAt" IS NULL
      AND p2."deletedAt" IS NULL
      AND p2."publishedAt" IS NOT NULL
      AND p2."publishedAt" <= NOW()
    GROUP BY p2."createdById"
    ORDER BY MAX(c2."updatedAt") DESC, p2."createdById" DESC
    LIMIT 10 OFFSET 0
  )
ORDER BY c."updatedAt" DESC, c.id DESC;
