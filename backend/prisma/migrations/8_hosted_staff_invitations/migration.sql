CREATE TABLE "hosted_staff_invitations" (
    "id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "username" VARCHAR(100) NOT NULL,
    "display_name" VARCHAR(150) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "role" "UserRole" NOT NULL,
    "issued_by" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "redeemed_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "email_proof_hash" VARCHAR(64),
    "email_proof_subject" VARCHAR(255),
    "email_proof_expires_at" TIMESTAMP(3),
    "email_proof_attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "hosted_staff_invitations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "hosted_staff_invitations_token_hash_key" ON "hosted_staff_invitations"("token_hash");
CREATE INDEX "hosted_staff_invitations_expires_at_idx" ON "hosted_staff_invitations"("expires_at");
