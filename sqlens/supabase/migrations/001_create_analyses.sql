-- SQLens: analyses table
-- Stores query analysis results with sharing support

CREATE TABLE IF NOT EXISTS analyses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  share_id TEXT UNIQUE,
  query_text TEXT NOT NULL,
  schema_text TEXT NOT NULL,
  query_hash TEXT,
  rule_results JSONB DEFAULT '[]'::jsonb,
  estimated_plan JSONB,
  claude_suggestions JSONB DEFAULT '[]'::jsonb,
  model_used TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Indexes
CREATE INDEX idx_analyses_user_id ON analyses(user_id);
CREATE INDEX idx_analyses_share_id ON analyses(share_id) WHERE share_id IS NOT NULL;
CREATE INDEX idx_analyses_query_hash ON analyses(query_hash) WHERE query_hash IS NOT NULL;
CREATE INDEX idx_analyses_created_at ON analyses(created_at DESC);

-- Row Level Security
ALTER TABLE analyses ENABLE ROW LEVEL SECURITY;

-- Users can read their own analyses
CREATE POLICY "Users can read own analyses"
  ON analyses FOR SELECT
  USING (auth.uid() = user_id);

-- Users can insert their own analyses
CREATE POLICY "Users can insert own analyses"
  ON analyses FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- Users can delete their own analyses
CREATE POLICY "Users can delete own analyses"
  ON analyses FOR DELETE
  USING (auth.uid() = user_id);

-- Anyone can read shared analyses (via share_id)
CREATE POLICY "Public read via share_id"
  ON analyses FOR SELECT
  USING (share_id IS NOT NULL);

-- Updated_at trigger
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER analyses_updated_at
  BEFORE UPDATE ON analyses
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();
