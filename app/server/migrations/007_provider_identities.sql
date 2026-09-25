-- Keep both Apple and Google subjects after an email-link merge.
-- Apple omits email on repeat sign-ins; overwriting the single (provider,
-- provider_sub) pair orphaned the first identity and minted a second account.
ALTER TABLE users ADD COLUMN IF NOT EXISTS apple_sub text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub text;
CREATE UNIQUE INDEX IF NOT EXISTS users_apple_sub_idx ON users (apple_sub) WHERE apple_sub IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_idx ON users (google_sub) WHERE google_sub IS NOT NULL;

UPDATE users SET apple_sub = provider_sub
  WHERE provider = 'apple' AND provider_sub IS NOT NULL AND apple_sub IS NULL;
UPDATE users SET google_sub = provider_sub
  WHERE provider = 'google' AND provider_sub IS NOT NULL AND google_sub IS NULL;
