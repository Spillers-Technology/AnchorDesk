-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "netviz_id" VARCHAR(64);

-- AlterTable
ALTER TABLE "devices" ADD COLUMN     "netviz_owns_company" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "probes" ADD COLUMN     "netviz_id" VARCHAR(64),
ADD COLUMN     "site" VARCHAR(120),
ALTER COLUMN "api_key" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "companies_netviz_id_key" ON "companies"("netviz_id");

-- CreateIndex
CREATE UNIQUE INDEX "probes_netviz_id_key" ON "probes"("netviz_id");
