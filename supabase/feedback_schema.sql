-- ============================================================================
-- Tide Workspace — Anonymous Public Feedback Wall (Supabase Migration)
-- ============================================================================
-- Everyone (anon & authenticated) can read and post anonymous public feedback.
-- No author names, emails, or user IDs are stored — 100% anonymous by design.
-- Clients cannot UPDATE or DELETE rows; moderation stays in Supabase Dashboard.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.public_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message TEXT NOT NULL CHECK (char_length(btrim(message)) BETWEEN 3 AND 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_public_feedback_created_at
  ON public.public_feedback (created_at DESC);

ALTER TABLE public.public_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS public_feedback_select_all ON public.public_feedback;
CREATE POLICY public_feedback_select_all
  ON public.public_feedback
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS public_feedback_insert_all ON public.public_feedback;
CREATE POLICY public_feedback_insert_all
  ON public.public_feedback
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (char_length(btrim(message)) BETWEEN 3 AND 500);

REVOKE ALL ON TABLE public.public_feedback FROM PUBLIC;
GRANT SELECT, INSERT ON TABLE public.public_feedback TO anon, authenticated;
