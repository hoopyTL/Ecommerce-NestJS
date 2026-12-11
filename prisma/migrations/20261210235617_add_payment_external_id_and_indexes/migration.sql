-- AlterTable
ALTER TABLE "PaymentTransaction" ADD COLUMN     "externalId" VARCHAR(100);

-- CreateIndex
CREATE INDEX "Payment_status_createdAt_idx" ON "Payment"("status", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentTransaction_referenceNumber_idx" ON "PaymentTransaction"("referenceNumber");

-- CreatePartialUniqueIndex
CREATE UNIQUE INDEX "PaymentTransaction_gateway_externalId_unique" ON "PaymentTransaction"("gateway", "externalId") WHERE "externalId" IS NOT NULL;
