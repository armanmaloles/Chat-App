CREATE INDEX IF NOT EXISTS "idx_messages_conversation_created_id"
ON "messages"
USING btree ("conversation_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);