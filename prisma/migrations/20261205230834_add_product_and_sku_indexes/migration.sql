-- CreateIndex
CREATE INDEX "Product_deletedAt_publishedAt_idx" ON "Product"("deletedAt", "publishedAt");

-- CreateIndex
CREATE INDEX "Product_createdById_deletedAt_idx" ON "Product"("createdById", "deletedAt");

-- Partial Unique Index for active SKUs (deletedAt IS NULL)
CREATE UNIQUE INDEX "SKU_productId_value_unique_active" ON "SKU" ("productId", "value") WHERE "deletedAt" IS NULL;

