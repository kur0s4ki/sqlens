-- The policy only checked that a share ID existed, not that the visitor knew it,
-- so anyone with the public key could list every shared analysis.
-- Shared analyses are served by the API, which looks them up by share ID.
DROP POLICY IF EXISTS "Public read via share_id" ON analyses;
