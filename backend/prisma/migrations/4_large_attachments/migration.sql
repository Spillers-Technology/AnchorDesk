-- Byte counts remain exact JSON numbers, including 2147483648 at the 2 GiB boundary.
ALTER TABLE "attachments" ALTER COLUMN "size" TYPE DOUBLE PRECISION;
CREATE TABLE "attachment_uploads" (
    "id" UUID PRIMARY KEY,
    "ticket_id" INTEGER NOT NULL,
    "owner" TEXT NOT NULL,
    "filename" VARCHAR(500) NOT NULL,
    "content_type" VARCHAR(150) NOT NULL,
    "size" DOUBLE PRECISION NOT NULL,
    "backend" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "parts" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "attachment_id" INTEGER,
    "expires_at" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "attachment_uploads_expires_at_idx" ON "attachment_uploads"("expires_at");
