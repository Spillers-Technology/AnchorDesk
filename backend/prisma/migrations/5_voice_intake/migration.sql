ALTER TABLE "tickets" ADD COLUMN "voice_call_id" UUID;
CREATE UNIQUE INDEX "tickets_voice_call_id_key" ON "tickets"("voice_call_id");
