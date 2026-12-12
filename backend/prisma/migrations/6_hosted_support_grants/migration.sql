CREATE TABLE "hosted_support_grants" (
    "issuer" TEXT NOT NULL,
    "subject" VARCHAR(255) NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "revision" BIGSERIAL NOT NULL,

    CONSTRAINT "hosted_support_grants_pkey" PRIMARY KEY ("issuer", "subject")
);

CREATE UNIQUE INDEX "hosted_support_grants_revision_key" ON "hosted_support_grants"("revision");
