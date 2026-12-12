CREATE TABLE "hosted_support_handoffs" (
    "id" UUID NOT NULL,
    "ticket_id" INTEGER NOT NULL,
    "requested_by" INTEGER NOT NULL,
    "actor" VARCHAR(150) NOT NULL,
    "session_id" UUID,
    "state" VARCHAR(32) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hosted_support_handoffs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "hosted_support_handoffs_ticket_id_created_at_idx"
    ON "hosted_support_handoffs"("ticket_id", "created_at");
ALTER TABLE "hosted_support_handoffs" ADD CONSTRAINT "hosted_support_handoffs_ticket_id_fkey"
    FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
