-- CreateIndex
CREATE INDEX "Order_userId_deletedAt_status_idx" ON "Order"("userId", "deletedAt", "status");

-- CreateIndex
CREATE INDEX "Order_shopId_deletedAt_status_idx" ON "Order"("shopId", "deletedAt", "status");

-- CreateIndex
CREATE INDEX "Order_paymentId_idx" ON "Order"("paymentId");

-- CreateIndex
CREATE INDEX "ProductSKUSnapshot_orderId_idx" ON "ProductSKUSnapshot"("orderId");
