ALTER TABLE "users"
ADD COLUMN "primaryProvider" "ProviderType" NOT NULL DEFAULT 'OPENAI',
ADD COLUMN "fallbackProvider" "ProviderType";
