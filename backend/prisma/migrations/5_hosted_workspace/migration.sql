ALTER TYPE "UserRole" ADD VALUE 'workspace_owner';

ALTER TABLE "users" ADD COLUMN "attended_screen_view" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "hosted_workspace" (
    "singleton" INTEGER NOT NULL DEFAULT 1,
    "id" UUID NOT NULL,
    "owner_user_id" INTEGER NOT NULL,
    "owner_issuer" TEXT NOT NULL,
    "owner_subject" TEXT NOT NULL,

    CONSTRAINT "hosted_workspace_pkey" PRIMARY KEY ("singleton")
);

CREATE UNIQUE INDEX "hosted_workspace_id_key" ON "hosted_workspace"("id");
CREATE UNIQUE INDEX "hosted_workspace_owner_user_id_key" ON "hosted_workspace"("owner_user_id");

ALTER TABLE "hosted_workspace" ADD CONSTRAINT "hosted_workspace_owner_user_id_fkey"
    FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
