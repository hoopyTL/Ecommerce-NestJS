-- Evidence-backed Catalog & Order indexes from 50k Zipf EXPLAIN (ANALYZE, BUFFERS)
-- NOTE: SKU.stock and SKU.updatedAt are intentionally NOT indexed to preserve PostgreSQL HOT Updates.

-- Enable pg_trgm for leading-wildcard multilingual ILIKE '%...%' acceleration
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateIndex (Prisma @@index definitions)
CREATE INDEX "Product_brandId_basePrice_id_idx" ON "Product"("brandId", "basePrice", "id" DESC);

-- CreateIndex
CREATE INDEX "Product_basePrice_id_idx" ON "Product"("basePrice", "id" DESC);

-- CreateIndex
CREATE INDEX "Order_shopId_status_createdAt_id_idx" ON "Order"("shopId", "status", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "Order_userId_createdAt_id_idx" ON "Order"("userId", "createdAt" DESC, "id" DESC);

-- Partial composite B-tree index for default storefront listing (ORDER BY createdAt DESC, id DESC)
CREATE INDEX "Product_active_published_createdAt_id_idx"
  ON "Product" ("createdAt" DESC, "id" DESC)
  INCLUDE ("publishedAt")
  WHERE "deletedAt" IS NULL AND "publishedAt" IS NOT NULL;

-- Partial GIN trigram indexes for multilingual substring search (Product.name + ProductTranslation.name ILIKE)
CREATE INDEX "Product_name_trgm_idx"
  ON "Product" USING GIN ("name" gin_trgm_ops)
  WHERE "deletedAt" IS NULL;

CREATE INDEX "ProductTranslation_name_trgm_idx"
  ON "ProductTranslation" USING GIN ("name" gin_trgm_ops)
  WHERE "deletedAt" IS NULL;
