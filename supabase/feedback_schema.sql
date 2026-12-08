-- ============================================================================
-- Tide Workspace — Anonymous Public Feedback Wall (v2: Like/Dislike + Admin Delete)
-- ============================================================================
-- 1. All authenticated users can read & post anonymous feedback (no author/email stored).
-- 2. Authenticated users can toggle Like (+1) or Dislike (-1) once per post via
--    SECURITY DEFINER RPCs so reaction counts stay public while voter user_ids stay private.
-- 3. Only admin account quangpm1301@gmail.com can DELETE feedback rows (enforced by RLS).
-- Idempotent: safe to re-run on an existing database.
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

DROP POLICY IF EXISTS public_feedback_admin_delete ON public.public_feedback;
CREATE POLICY public_feedback_admin_delete
  ON public.public_feedback
  FOR DELETE
  TO authenticated
  USING (lower(coalesce(auth.jwt() ->> 'email', '')) = 'quangpm1301@gmail.com');

REVOKE ALL ON TABLE public.public_feedback FROM PUBLIC;
GRANT SELECT, INSERT ON TABLE public.public_feedback TO anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.public_feedback TO authenticated;

-- ----------------------------------------------------------------------------
-- Reactions table (1 vote per authenticated user per feedback item)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.public_feedback_reactions (
  feedback_id UUID NOT NULL REFERENCES public.public_feedback(id) ON DELETE CASCADE,
  user_id UUID NOT NULL DEFAULT auth.uid(),
  reaction SMALLINT NOT NULL CHECK (reaction IN (1, -1)),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (feedback_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_public_feedback_reactions_feedback_id
  ON public.public_feedback_reactions (feedback_id);

ALTER TABLE public.public_feedback_reactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS public_feedback_reactions_select_own ON public.public_feedback_reactions;
CREATE POLICY public_feedback_reactions_select_own
  ON public.public_feedback_reactions
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- All reaction writes go through rpc_toggle_feedback_reaction
REVOKE ALL ON TABLE public.public_feedback_reactions FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- RPC: List public feedback with aggregate like/dislike counts + caller's reaction
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_list_public_feedback(p_limit INTEGER DEFAULT 60)
RETURNS TABLE (
  id UUID,
  message TEXT,
  created_at TIMESTAMPTZ,
  like_count INTEGER,
  dislike_count INTEGER,
  my_reaction SMALLINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT
    f.id,
    f.message,
    f.created_at,
    COALESCE(SUM(CASE WHEN r.reaction = 1 THEN 1 ELSE 0 END), 0)::INTEGER AS like_count,
    COALESCE(SUM(CASE WHEN r.reaction = -1 THEN 1 ELSE 0 END), 0)::INTEGER AS dislike_count,
    COALESCE(MAX(CASE WHEN r.user_id = auth.uid() THEN r.reaction ELSE NULL END), 0)::SMALLINT AS my_reaction
  FROM public.public_feedback f
  LEFT JOIN public.public_feedback_reactions r
    ON r.feedback_id = f.id
  GROUP BY f.id, f.message, f.created_at
  ORDER BY f.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 60), 200));
$$;

-- ----------------------------------------------------------------------------
-- RPC: Toggle Like (+1) or Dislike (-1) for current authenticated user
-- Clicking the active reaction again removes it; clicking the opposite switches it.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_toggle_feedback_reaction(
  p_feedback_id UUID,
  p_reaction SMALLINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_existing SMALLINT;
  v_my_reaction SMALLINT := 0;
  v_likes INTEGER := 0;
  v_dislikes INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to react to feedback.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_reaction NOT IN (1, -1) THEN
    RAISE EXCEPTION 'Invalid reaction value (%). Must be 1 or -1.', p_reaction
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.public_feedback WHERE id = p_feedback_id) THEN
    RAISE EXCEPTION 'Feedback item not found.'
      USING ERRCODE = 'no_data_found';
  END IF;

  SELECT reaction
    INTO v_existing
    FROM public.public_feedback_reactions
   WHERE feedback_id = p_feedback_id
     AND user_id = v_uid;

  IF v_existing IS NULL THEN
    INSERT INTO public.public_feedback_reactions (feedback_id, user_id, reaction, updated_at)
    VALUES (p_feedback_id, v_uid, p_reaction, now());
    v_my_reaction := p_reaction;
  ELSIF v_existing = p_reaction THEN
    DELETE FROM public.public_feedback_reactions
     WHERE feedback_id = p_feedback_id
       AND user_id = v_uid;
    v_my_reaction := 0;
  ELSE
    UPDATE public.public_feedback_reactions
       SET reaction = p_reaction, updated_at = now()
     WHERE feedback_id = p_feedback_id
       AND user_id = v_uid;
    v_my_reaction := p_reaction;
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN reaction = 1 THEN 1 ELSE 0 END), 0)::INTEGER,
    COALESCE(SUM(CASE WHEN reaction = -1 THEN 1 ELSE 0 END), 0)::INTEGER
    INTO v_likes, v_dislikes
    FROM public.public_feedback_reactions
   WHERE feedback_id = p_feedback_id;

  RETURN jsonb_build_object(
    'feedback_id', p_feedback_id,
    'like_count', v_likes,
    'dislike_count', v_dislikes,
    'my_reaction', v_my_reaction
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_list_public_feedback(INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_toggle_feedback_reaction(UUID, SMALLINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_list_public_feedback(INTEGER) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_toggle_feedback_reaction(UUID, SMALLINT) TO authenticated;
