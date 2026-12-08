-- ============================================================================
-- Tide Workspace — PostgreSQL / Supabase Schema & Sync Prototype (v4.1)
-- ============================================================================
-- Design guarantees:
-- 1. RPC-only writes for synced tables (REVOKE direct INSERT/UPDATE/DELETE from authenticated)
-- 2. Per-workspace serialized commit_seq via workspace_meta FOR UPDATE (no sequence-commit inversion)
-- 3. Immutable sync_commit_log per commit_seq + REPEATABLE READ pull (no split batches)
-- 4. Consistent rpc_get_workspace_snapshot for new device / RESYNC_REQUIRED / post-Replace
-- 5. Exact check order under lock: applied_ops -> RETRY_WINDOW_EXPIRED_RECONCILE -> EPOCH_MISMATCH -> version check
-- 6. Composite FKs enforcing same user_id (and project_id), column-scoped ON DELETE SET NULL,
--    recursive cycle guard, refund cap lock, and AFTER DELETE tombstone triggers for CASCADE
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- Helper: Deterministic UUIDv5-like stable UUID from (namespace_uuid, key_text)
-- Uses built-in pg_catalog.sha256(bytea) (PostgreSQL 11+) so it works cleanly
-- under hardened `SET search_path = pg_catalog, public` without extension paths.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tide_deterministic_uuid(p_namespace UUID, p_name TEXT)
RETURNS UUID
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_hash BYTEA;
  v_hex TEXT;
BEGIN
  v_hash := pg_catalog.sha256(convert_to(p_namespace::text || ':' || p_name, 'UTF8'));
  v_hex := encode(substring(v_hash FROM 1 FOR 16), 'hex');
  -- Set version nibble to 5 and variant bits to 10xx
  v_hex := overlay(v_hex PLACING '5' FROM 13 FOR 1);
  v_hex := overlay(v_hex PLACING '8' FROM 17 FOR 1);
  RETURN (
    substr(v_hex, 1, 8) || '-' ||
    substr(v_hex, 9, 4) || '-' ||
    substr(v_hex, 13, 4) || '-' ||
    substr(v_hex, 17, 4) || '-' ||
    substr(v_hex, 21, 12)
  )::UUID;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. Workspace Metadata (Single Serialization Lock & Epoch/Cursor Authority)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workspace_meta (
  user_id UUID PRIMARY KEY,
  workspace_epoch INTEGER NOT NULL DEFAULT 1 CHECK (workspace_epoch >= 1),
  last_commit_seq BIGINT NOT NULL DEFAULT 0 CHECK (last_commit_seq >= 0),
  min_retained_commit_seq BIGINT NOT NULL DEFAULT 0 CHECK (min_retained_commit_seq >= 0),
  min_retained_op_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  account_preferences JSONB NOT NULL DEFAULT '{
    "bgMode": "ocean",
    "gradientId": "coastal-mist",
    "oceanNight": false,
    "glassOpacity": 50,
    "glassBlur": 9,
    "completedDisplay": "strike",
    "excludedReportIds": []
  }'::JSONB,
  server_version INTEGER NOT NULL DEFAULT 1 CHECK (server_version >= 1),
  commit_seq BIGINT NOT NULL DEFAULT 0 CHECK (commit_seq >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. Task Groups & Note Groups (Protected Deterministic Default Groups)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.task_groups (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (length(btrim(name)) > 0),
  color TEXT NOT NULL CHECK (length(btrim(color)) > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  server_version INTEGER NOT NULL DEFAULT 1 CHECK (server_version >= 1),
  commit_seq BIGINT NOT NULL CHECK (commit_seq >= 0),
  deleted_at TIMESTAMPTZ,
  delete_batch_id UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_task_groups_one_default
  ON public.task_groups (user_id)
  WHERE is_default = TRUE AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.note_groups (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (length(btrim(name)) > 0),
  color TEXT NOT NULL CHECK (length(btrim(color)) > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  server_version INTEGER NOT NULL DEFAULT 1 CHECK (server_version >= 1),
  commit_seq BIGINT NOT NULL CHECK (commit_seq >= 0),
  deleted_at TIMESTAMPTZ,
  delete_batch_id UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_note_groups_one_default
  ON public.note_groups (user_id)
  WHERE is_default = TRUE AND deleted_at IS NULL;

-- Protect default groups from unsetting is_default, soft-delete, or hard-delete
CREATE OR REPLACE FUNCTION public.trg_protect_default_group()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.is_default THEN
      RAISE EXCEPTION 'Cannot permanently delete default group (%).', OLD.id
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.is_default AND (NEW.is_default IS NOT TRUE OR NEW.deleted_at IS NOT NULL) THEN
      RAISE EXCEPTION 'Cannot unset or soft-delete default group (%).', OLD.id
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_default_task_group ON public.task_groups;
CREATE TRIGGER protect_default_task_group
  BEFORE UPDATE OR DELETE ON public.task_groups
  FOR EACH ROW EXECUTE FUNCTION public.trg_protect_default_group();

DROP TRIGGER IF EXISTS protect_default_note_group ON public.note_groups;
CREATE TRIGGER protect_default_note_group
  BEFORE UPDATE OR DELETE ON public.note_groups
  FOR EACH ROW EXECUTE FUNCTION public.trg_protect_default_group();

-- ----------------------------------------------------------------------------
-- 3. Work Items (Unified Tasks & Reminders) + Orthogonal Exceptions
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.work_items (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('task', 'reminder')),
  group_id UUID,
  original_group_name TEXT,
  title TEXT NOT NULL CHECK (length(btrim(title)) > 0),
  notes TEXT NOT NULL DEFAULT '',
  anchor_date DATE,
  anchor_day SMALLINT CHECK (anchor_day IS NULL OR (anchor_day BETWEEN 1 AND 31)),
  due_date DATE,
  due_time TEXT CHECK (due_time IS NULL OR due_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  series_end_date DATE,
  series_root_id UUID,
  split_from_id UUID,
  advance_alerts TEXT[] NOT NULL DEFAULT '{}',
  recurrence_rule JSONB,
  is_important BOOLEAN NOT NULL DEFAULT FALSE,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at TIMESTAMPTZ,
  server_version INTEGER NOT NULL DEFAULT 1 CHECK (server_version >= 1),
  commit_seq BIGINT NOT NULL CHECK (commit_seq >= 0),
  deleted_at TIMESTAMPTZ,
  delete_batch_id UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, id),
  CHECK ((kind = 'task' AND group_id IS NOT NULL) OR kind = 'reminder'),
  CHECK (kind <> 'reminder' OR due_date IS NOT NULL),
  CHECK (series_end_date IS NULL OR anchor_date IS NULL OR series_end_date >= anchor_date),
  CONSTRAINT fk_work_items_group
    FOREIGN KEY (user_id, group_id) REFERENCES public.task_groups(user_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_work_items_series_root
    FOREIGN KEY (user_id, series_root_id) REFERENCES public.work_items(user_id, id)
    ON DELETE SET NULL (series_root_id),
  CONSTRAINT fk_work_items_split_from
    FOREIGN KEY (user_id, split_from_id) REFERENCES public.work_items(user_id, id)
    ON DELETE SET NULL (split_from_id)
);

CREATE INDEX IF NOT EXISTS idx_work_items_user_due
  ON public.work_items (user_id, deleted_at, due_date);

CREATE TABLE IF NOT EXISTS public.work_item_exceptions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  work_item_id UUID NOT NULL,
  occurrence_date DATE NOT NULL,
  is_skipped BOOLEAN NOT NULL DEFAULT FALSE,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at TIMESTAMPTZ,
  override_title TEXT CHECK (override_title IS NULL OR length(btrim(override_title)) > 0),
  override_notes TEXT,
  override_due_date DATE,
  override_due_time TEXT CHECK (override_due_time IS NULL OR override_due_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  override_is_important BOOLEAN,
  server_version INTEGER NOT NULL DEFAULT 1 CHECK (server_version >= 1),
  commit_seq BIGINT NOT NULL CHECK (commit_seq >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, id),
  UNIQUE (user_id, work_item_id, occurrence_date),
  CHECK (NOT (is_skipped AND completed)),
  CONSTRAINT fk_exceptions_work_item
    FOREIGN KEY (user_id, work_item_id) REFERENCES public.work_items(user_id, id)
    ON DELETE CASCADE
);

-- ----------------------------------------------------------------------------
-- 4. Quick Notes
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quick_notes (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  group_id UUID NOT NULL,
  original_group_name TEXT,
  content TEXT NOT NULL CHECK (length(btrim(content)) > 0),
  color TEXT,
  links JSONB NOT NULL DEFAULT '[]'::JSONB,
  sort_order INTEGER NOT NULL DEFAULT 0,
  server_version INTEGER NOT NULL DEFAULT 1 CHECK (server_version >= 1),
  commit_seq BIGINT NOT NULL CHECK (commit_seq >= 0),
  deleted_at TIMESTAMPTZ,
  delete_batch_id UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, id),
  CONSTRAINT fk_quick_notes_group
    FOREIGN KEY (user_id, group_id) REFERENCES public.note_groups(user_id, id)
    ON DELETE RESTRICT
);

-- ----------------------------------------------------------------------------
-- 5. Projects & Project Nodes (Same-Project FK + Recursive Cycle Guard)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  title TEXT NOT NULL CHECK (length(btrim(title)) > 0),
  color TEXT,
  orbit_angle REAL NOT NULL DEFAULT 0,
  server_version INTEGER NOT NULL DEFAULT 1 CHECK (server_version >= 1),
  commit_seq BIGINT NOT NULL CHECK (commit_seq >= 0),
  deleted_at TIMESTAMPTZ,
  delete_batch_id UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, id)
);

CREATE TABLE IF NOT EXISTS public.project_nodes (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  project_id UUID NOT NULL,
  parent_id UUID,
  title TEXT NOT NULL CHECK (length(btrim(title)) > 0),
  rich_note TEXT NOT NULL DEFAULT '',
  x REAL NOT NULL DEFAULT 0,
  y REAL NOT NULL DEFAULT 0,
  is_todo BOOLEAN NOT NULL DEFAULT FALSE,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  server_version INTEGER NOT NULL DEFAULT 1 CHECK (server_version >= 1),
  commit_seq BIGINT NOT NULL CHECK (commit_seq >= 0),
  deleted_at TIMESTAMPTZ,
  delete_batch_id UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, id),
  UNIQUE (user_id, project_id, id),
  CHECK (parent_id IS NULL OR parent_id <> id),
  CONSTRAINT fk_project_nodes_project
    FOREIGN KEY (user_id, project_id) REFERENCES public.projects(user_id, id)
    ON DELETE CASCADE,
  CONSTRAINT fk_project_nodes_parent
    FOREIGN KEY (user_id, project_id, parent_id) REFERENCES public.project_nodes(user_id, project_id, id)
    ON DELETE CASCADE
);

CREATE OR REPLACE FUNCTION public.trg_prevent_project_node_cycle()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_has_cycle BOOLEAN;
  v_depth INTEGER;
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;

  WITH RECURSIVE ancestors(node_id, depth) AS (
    SELECT NEW.parent_id, 1
    UNION ALL
    SELECT pn.parent_id, a.depth + 1
    FROM public.project_nodes pn
    JOIN ancestors a ON pn.id = a.node_id AND pn.user_id = NEW.user_id AND pn.project_id = NEW.project_id
    WHERE pn.parent_id IS NOT NULL AND a.depth < 33
  )
  SELECT EXISTS(SELECT 1 FROM ancestors WHERE node_id = NEW.id), COALESCE(MAX(depth), 0)
  INTO v_has_cycle, v_depth
  FROM ancestors;

  IF v_has_cycle THEN
    RAISE EXCEPTION 'Cycle detected in project_nodes for node %.', NEW.id
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_depth > 32 THEN
    RAISE EXCEPTION 'Maximum project_nodes depth (32) exceeded for node %.', NEW.id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_project_node_cycle ON public.project_nodes;
CREATE TRIGGER prevent_project_node_cycle
  BEFORE INSERT OR UPDATE OF parent_id, project_id ON public.project_nodes
  FOR EACH ROW EXECUTE FUNCTION public.trg_prevent_project_node_cycle();

-- ----------------------------------------------------------------------------
-- 6. Finance (Integer VND BIGINT, Refund Cap Lock, Fund Archive Protection)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.finance_funds (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (length(btrim(name)) > 0),
  bank_code TEXT,
  color TEXT NOT NULL DEFAULT '#2563eb',
  opening_balance_vnd BIGINT NOT NULL DEFAULT 0
    CHECK (opening_balance_vnd BETWEEN -999999999999999 AND 999999999999999),
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  server_version INTEGER NOT NULL DEFAULT 1 CHECK (server_version >= 1),
  commit_seq BIGINT NOT NULL CHECK (commit_seq >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, id)
);

CREATE TABLE IF NOT EXISTS public.finance_transactions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('income', 'expense', 'transfer', 'refund')),
  fund_id UUID NOT NULL,
  counterparty_fund_id UUID,
  refund_of_tx_id UUID,
  category TEXT NOT NULL CHECK (length(btrim(category)) > 0),
  title TEXT NOT NULL CHECK (length(btrim(title)) > 0),
  amount_vnd BIGINT NOT NULL CHECK (amount_vnd BETWEEN 1 AND 999999999999999),
  tx_date DATE NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  server_version INTEGER NOT NULL DEFAULT 1 CHECK (server_version >= 1),
  commit_seq BIGINT NOT NULL CHECK (commit_seq >= 0),
  deleted_at TIMESTAMPTZ,
  delete_batch_id UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, id),
  CHECK (
    (kind = 'transfer' AND counterparty_fund_id IS NOT NULL AND counterparty_fund_id <> fund_id)
    OR (kind <> 'transfer' AND counterparty_fund_id IS NULL)
  ),
  CHECK (
    (kind = 'refund' AND refund_of_tx_id IS NOT NULL AND refund_of_tx_id <> id)
    OR (kind <> 'refund' AND refund_of_tx_id IS NULL)
  ),
  CONSTRAINT fk_finance_tx_fund
    FOREIGN KEY (user_id, fund_id) REFERENCES public.finance_funds(user_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_finance_tx_counterparty
    FOREIGN KEY (user_id, counterparty_fund_id) REFERENCES public.finance_funds(user_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_finance_tx_refund_of
    FOREIGN KEY (user_id, refund_of_tx_id) REFERENCES public.finance_transactions(user_id, id)
    ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.finance_monthly_budgets (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  year_month TEXT NOT NULL CHECK (year_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  category TEXT NOT NULL CHECK (length(btrim(category)) > 0),
  limit_vnd BIGINT NOT NULL CHECK (limit_vnd BETWEEN 0 AND 999999999999999),
  server_version INTEGER NOT NULL DEFAULT 1 CHECK (server_version >= 1),
  commit_seq BIGINT NOT NULL CHECK (commit_seq >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, id),
  UNIQUE (user_id, year_month, category)
);

-- Lock parent expense row FOR UPDATE and validate refund cap on concurrent writes
CREATE OR REPLACE FUNCTION public.trg_validate_finance_refund()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_parent public.finance_transactions%ROWTYPE;
  v_refund_sum BIGINT;
BEGIN
  -- Case 1: Refund inserted or updated (active)
  IF NEW.kind = 'refund' AND NEW.deleted_at IS NULL THEN
    SELECT * INTO v_parent
    FROM public.finance_transactions
    WHERE user_id = NEW.user_id AND id = NEW.refund_of_tx_id
    FOR UPDATE;

    IF NOT FOUND OR v_parent.kind <> 'expense' OR v_parent.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'Refund must reference an active expense in the same account.'
        USING ERRCODE = 'check_violation';
    END IF;

    SELECT COALESCE(SUM(amount_vnd), 0) INTO v_refund_sum
    FROM public.finance_transactions
    WHERE user_id = NEW.user_id
      AND refund_of_tx_id = NEW.refund_of_tx_id
      AND deleted_at IS NULL
      AND id <> NEW.id;

    IF (v_refund_sum + NEW.amount_vnd) > v_parent.amount_vnd THEN
      RAISE EXCEPTION 'Cumulative refunds (% + %) exceed original expense (%).',
        v_refund_sum, NEW.amount_vnd, v_parent.amount_vnd
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Case 2: Expense updated (check its amount is not reduced below active refunds)
  IF TG_OP = 'UPDATE' AND NEW.kind = 'expense' THEN
    SELECT COALESCE(SUM(amount_vnd), 0) INTO v_refund_sum
    FROM public.finance_transactions
    WHERE user_id = NEW.user_id
      AND refund_of_tx_id = NEW.id
      AND deleted_at IS NULL;

    IF NEW.deleted_at IS NULL AND NEW.amount_vnd < v_refund_sum THEN
      RAISE EXCEPTION 'Cannot reduce expense (%) below active refunds (%).',
        NEW.amount_vnd, v_refund_sum
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.deleted_at IS NOT NULL AND v_refund_sum > 0 THEN
      RAISE EXCEPTION 'Cannot soft-delete expense while active linked refunds exist.'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_finance_refund ON public.finance_transactions;
CREATE TRIGGER validate_finance_refund
  BEFORE INSERT OR UPDATE ON public.finance_transactions
  FOR EACH ROW EXECUTE FUNCTION public.trg_validate_finance_refund();

-- ----------------------------------------------------------------------------
-- 7. Sync Infrastructure: Immutable Commit Log, Tombstones, Idempotency & Staging
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sync_commit_log (
  user_id UUID NOT NULL,
  commit_seq BIGINT NOT NULL CHECK (commit_seq >= 1),
  command_type TEXT NOT NULL,
  op_id UUID,
  entries JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, commit_seq)
);

CREATE TABLE IF NOT EXISTS public.sync_tombstones (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  commit_seq BIGINT NOT NULL CHECK (commit_seq >= 0),
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sync_tombstones_user_seq
  ON public.sync_tombstones (user_id, commit_seq);

CREATE TABLE IF NOT EXISTS public.applied_ops (
  user_id UUID NOT NULL,
  op_id UUID NOT NULL,
  command_type TEXT NOT NULL,
  result_json JSONB NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, op_id)
);

CREATE TABLE IF NOT EXISTS public.backup_upload_sessions (
  upload_id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  expected_chunks INTEGER NOT NULL CHECK (expected_chunks BETWEEN 1 AND 200),
  total_bytes INTEGER NOT NULL DEFAULT 0 CHECK (total_bytes BETWEEN 0 AND 10485760),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'committing', 'committed', 'aborted')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.backup_staging_chunks (
  upload_id UUID NOT NULL REFERENCES public.backup_upload_sessions(upload_id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
  payload TEXT NOT NULL,
  byte_length INTEGER NOT NULL CHECK (byte_length > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (upload_id, chunk_index)
);

-- Automatic tombstone trigger for hard deletes (including ON DELETE CASCADE)
CREATE OR REPLACE FUNCTION public.trg_emit_sync_tombstone()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_seq BIGINT;
BEGIN
  v_seq := COALESCE(NULLIF(current_setting('tide.current_commit_seq', true), '')::BIGINT, 0);
  INSERT INTO public.sync_tombstones (user_id, entity_type, entity_id, commit_seq)
  VALUES (OLD.user_id, TG_TABLE_NAME, OLD.id, v_seq);
  RETURN OLD;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'task_groups', 'note_groups', 'work_items', 'work_item_exceptions',
    'quick_notes', 'projects', 'project_nodes',
    'finance_funds', 'finance_transactions', 'finance_monthly_budgets'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS emit_tombstone_%I ON public.%I;', t, t);
    EXECUTE format(
      'CREATE TRIGGER emit_tombstone_%I AFTER DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.trg_emit_sync_tombstone();',
      t, t
    );
  END LOOP;
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. Row Level Security & RPC-Only Write Hardening
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'workspace_meta', 'task_groups', 'note_groups', 'work_items', 'work_item_exceptions',
    'quick_notes', 'projects', 'project_nodes',
    'finance_funds', 'finance_transactions', 'finance_monthly_budgets',
    'sync_commit_log', 'sync_tombstones', 'applied_ops',
    'backup_upload_sessions', 'backup_staging_chunks'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
    EXECUTE format('DROP POLICY IF EXISTS p_select_own ON public.%I;', t);
    EXECUTE format(
      'CREATE POLICY p_select_own ON public.%I FOR SELECT USING (auth.uid() = user_id);',
      t
    );
    -- Revoke direct client writes if authenticated role exists (Supabase)
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON public.%I FROM authenticated;', t);
    END IF;
  END LOOP;
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. Phase 1 Prototype RPCs (Locked commit_seq, Immutable Commit Log,
--    Idempotent Retry Before Epoch, Consistent REPEATABLE READ Pull & Snapshot)
-- ----------------------------------------------------------------------------

-- Helper to resolve actor user_id (supports Supabase auth.uid(), PostgREST request.jwt.claims JSON, and local SQL tests)
CREATE OR REPLACE FUNCTION public.tide_actor_uid()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid UUID;
  v_claims TEXT;
  v_sub TEXT;
BEGIN
  BEGIN
    v_sub := auth.uid()::text;
  EXCEPTION WHEN undefined_function OR invalid_schema_name THEN
    v_sub := NULL;
  END;

  IF v_sub IS NULL THEN
    v_claims := NULLIF(current_setting('request.jwt.claims', true), '');
    IF v_claims IS NOT NULL THEN
      v_sub := v_claims::jsonb->>'sub';
    END IF;
  END IF;

  IF v_sub IS NULL THEN
    v_sub := NULLIF(current_setting('request.jwt.claim.sub', true), '');
  END IF;

  v_uid := NULLIF(v_sub, '')::UUID;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthenticated actor.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN v_uid;
END;
$$;

-- 9A. Race-safe workspace & default group initialization
CREATE OR REPLACE FUNCTION public.rpc_ensure_workspace_defaults()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid UUID := public.tide_actor_uid();
  v_meta public.workspace_meta%ROWTYPE;
  v_def_task_group UUID := public.tide_deterministic_uuid(v_uid, 'tide:default_task_group');
  v_def_note_group UUID := public.tide_deterministic_uuid(v_uid, 'tide:default_note_group');
BEGIN
  INSERT INTO public.workspace_meta (user_id)
  VALUES (v_uid)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_meta
  FROM public.workspace_meta
  WHERE user_id = v_uid
  FOR UPDATE;

  INSERT INTO public.task_groups (id, user_id, name, color, sort_order, is_default, server_version, commit_seq)
  VALUES (v_def_task_group, v_uid, 'Cần làm', '#2563eb', 0, TRUE, 1, v_meta.last_commit_seq)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.note_groups (id, user_id, name, color, sort_order, is_default, server_version, commit_seq)
  VALUES (v_def_note_group, v_uid, 'Ý tưởng', '#1d8a99', 0, TRUE, 1, v_meta.last_commit_seq)
  ON CONFLICT (id) DO NOTHING;

  RETURN jsonb_build_object(
    'workspace_epoch', v_meta.workspace_epoch,
    'last_commit_seq', v_meta.last_commit_seq,
    'default_task_group_id', v_def_task_group,
    'default_note_group_id', v_def_note_group
  );
END;
$$;

-- 9B. Prototype Batch Command: Delete custom task_group & reassign active tasks atomically
CREATE OR REPLACE FUNCTION public.rpc_delete_task_group_atomic(
  p_op_id UUID,
  p_op_created_at TIMESTAMPTZ,
  p_expected_epoch INTEGER,
  p_group_id UUID,
  p_group_base_version INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid UUID := public.tide_actor_uid();
  v_meta public.workspace_meta%ROWTYPE;
  v_prev JSONB;
  v_group public.task_groups%ROWTYPE;
  v_def_group_id UUID := public.tide_deterministic_uuid(v_uid, 'tide:default_task_group');
  v_seq BIGINT;
  v_entries JSONB := '[]'::JSONB;
  v_item RECORD;
  v_result JSONB;
BEGIN
  -- 1. Lock workspace_meta FIRST (serializes all writes & commit_seq for this user)
  SELECT * INTO v_meta FROM public.workspace_meta WHERE user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Workspace not initialized.';
  END IF;

  -- 2. Check idempotency BEFORE epoch check
  SELECT result_json INTO v_prev
  FROM public.applied_ops
  WHERE user_id = v_uid AND op_id = p_op_id;
  IF FOUND THEN
    RETURN v_prev;
  END IF;

  -- 3. Check retry window expiry before mutating
  IF p_op_created_at < v_meta.min_retained_op_at THEN
    RETURN jsonb_build_object(
      'status', 'RETRY_WINDOW_EXPIRED_RECONCILE',
      'min_retained_op_at', v_meta.min_retained_op_at
    );
  END IF;

  -- 4. Check expected epoch
  IF p_expected_epoch <> v_meta.workspace_epoch THEN
    RETURN jsonb_build_object(
      'status', 'EPOCH_MISMATCH',
      'current_epoch', v_meta.workspace_epoch
    );
  END IF;

  -- 5. Validate target group & version
  SELECT * INTO v_group
  FROM public.task_groups
  WHERE user_id = v_uid AND id = p_group_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'NOT_FOUND');
  END IF;

  IF v_group.server_version <> p_group_base_version THEN
    RETURN jsonb_build_object(
      'status', 'CONFLICT',
      'server_version', v_group.server_version,
      'server_snapshot', to_jsonb(v_group)
    );
  END IF;

  -- 6. Allocate single monotonic commit_seq for the entire atomic command
  v_seq := v_meta.last_commit_seq + 1;
  PERFORM set_config('tide.current_commit_seq', v_seq::text, true);

  UPDATE public.workspace_meta
  SET last_commit_seq = v_seq, updated_at = now()
  WHERE user_id = v_uid;

  -- Reassign active child tasks to protected default group
  FOR v_item IN
    UPDATE public.work_items
    SET group_id = v_def_group_id,
        original_group_name = v_group.name,
        server_version = server_version + 1,
        commit_seq = v_seq,
        updated_at = now()
    WHERE user_id = v_uid AND group_id = p_group_id AND deleted_at IS NULL
    RETURNING *
  LOOP
    v_entries := v_entries || jsonb_build_array(
      jsonb_build_object('entity_type', 'work_items', 'op', 'upsert', 'row', to_jsonb(v_item))
    );
  END LOOP;

  -- Soft-delete the custom group
  UPDATE public.task_groups
  SET deleted_at = now(),
      server_version = server_version + 1,
      commit_seq = v_seq,
      updated_at = now()
  WHERE user_id = v_uid AND id = p_group_id
  RETURNING * INTO v_group;

  v_entries := v_entries || jsonb_build_array(
    jsonb_build_object('entity_type', 'task_groups', 'op', 'upsert', 'row', to_jsonb(v_group))
  );

  -- Record immutable commit log entry
  INSERT INTO public.sync_commit_log (user_id, commit_seq, command_type, op_id, entries)
  VALUES (v_uid, v_seq, 'delete_task_group_and_reassign', p_op_id, v_entries);

  v_result := jsonb_build_object(
    'status', 'OK',
    'commit_seq', v_seq,
    'workspace_epoch', v_meta.workspace_epoch,
    'group_server_version', v_group.server_version
  );

  INSERT INTO public.applied_ops (user_id, op_id, command_type, result_json)
  VALUES (v_uid, p_op_id, 'delete_task_group_and_reassign', v_result);

  RETURN v_result;
END;
$$;

-- 9C. Prototype Replace Workspace (Proves idempotent retry even after epoch increments!)
CREATE OR REPLACE FUNCTION public.rpc_replace_workspace_prototype(
  p_op_id UUID,
  p_op_created_at TIMESTAMPTZ,
  p_expected_epoch INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid UUID := public.tide_actor_uid();
  v_meta public.workspace_meta%ROWTYPE;
  v_prev JSONB;
  v_new_epoch INTEGER;
  v_seq BIGINT;
  v_result JSONB;
BEGIN
  SELECT * INTO v_meta FROM public.workspace_meta WHERE user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Workspace not initialized.';
  END IF;

  -- Check applied_ops BEFORE epoch so a dropped response on Replace retries cleanly!
  SELECT result_json INTO v_prev
  FROM public.applied_ops
  WHERE user_id = v_uid AND op_id = p_op_id;
  IF FOUND THEN
    RETURN v_prev;
  END IF;

  IF p_op_created_at < v_meta.min_retained_op_at THEN
    RETURN jsonb_build_object('status', 'RETRY_WINDOW_EXPIRED_RECONCILE');
  END IF;

  IF p_expected_epoch <> v_meta.workspace_epoch THEN
    RETURN jsonb_build_object('status', 'EPOCH_MISMATCH', 'current_epoch', v_meta.workspace_epoch);
  END IF;

  v_new_epoch := v_meta.workspace_epoch + 1;
  v_seq := v_meta.last_commit_seq + 1;
  PERFORM set_config('tide.current_commit_seq', v_seq::text, true);

  UPDATE public.workspace_meta
  SET workspace_epoch = v_new_epoch,
      last_commit_seq = v_seq,
      min_retained_commit_seq = v_seq,
      server_version = server_version + 1,
      commit_seq = v_seq,
      updated_at = now()
  WHERE user_id = v_uid;

  INSERT INTO public.sync_commit_log (user_id, commit_seq, command_type, op_id, entries)
  VALUES (v_uid, v_seq, 'replace_workspace', p_op_id, '[]'::JSONB);

  v_result := jsonb_build_object(
    'status', 'OK',
    'workspace_epoch', v_new_epoch,
    'commit_seq', v_seq
  );

  INSERT INTO public.applied_ops (user_id, op_id, command_type, result_json)
  VALUES (v_uid, p_op_id, 'replace_workspace', v_result);

  RETURN v_result;
END;
$$;

-- 9D. Pull Delta from Immutable sync_commit_log (Never Splits a Commit!)
CREATE OR REPLACE FUNCTION public.rpc_pull_changes(
  p_cursor BIGINT,
  p_expected_epoch INTEGER,
  p_max_commits INTEGER DEFAULT 50
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid UUID := public.tide_actor_uid();
  v_meta public.workspace_meta%ROWTYPE;
  v_commits JSONB;
  v_next_cursor BIGINT;
  v_has_more BOOLEAN;
BEGIN
  -- Caller runs inside REPEATABLE READ READ ONLY transaction (or single consistent snapshot)
  SELECT * INTO v_meta FROM public.workspace_meta WHERE user_id = v_uid;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'NOT_INITIALIZED');
  END IF;

  IF p_expected_epoch <> v_meta.workspace_epoch THEN
    RETURN jsonb_build_object(
      'status', 'EPOCH_MISMATCH',
      'current_epoch', v_meta.workspace_epoch
    );
  END IF;

  IF p_cursor > 0 AND p_cursor < v_meta.min_retained_commit_seq THEN
    RETURN jsonb_build_object(
      'status', 'RESYNC_REQUIRED',
      'current_epoch', v_meta.workspace_epoch,
      'min_retained_commit_seq', v_meta.min_retained_commit_seq
    );
  END IF;

  WITH page AS (
    SELECT commit_seq, command_type, entries, created_at
    FROM public.sync_commit_log
    WHERE user_id = v_uid AND commit_seq > p_cursor
    ORDER BY commit_seq ASC
    LIMIT GREATEST(1, LEAST(p_max_commits, 200))
  )
  SELECT
    COALESCE(jsonb_agg(jsonb_build_object(
      'commit_seq', commit_seq,
      'command_type', command_type,
      'entries', entries,
      'created_at', created_at
    ) ORDER BY commit_seq ASC), '[]'::JSONB),
    COALESCE(MAX(commit_seq), p_cursor)
  INTO v_commits, v_next_cursor
  FROM page;

  SELECT EXISTS(
    SELECT 1 FROM public.sync_commit_log
    WHERE user_id = v_uid AND commit_seq > v_next_cursor
  ) INTO v_has_more;

  RETURN jsonb_build_object(
    'status', 'OK',
    'workspace_epoch', v_meta.workspace_epoch,
    'commits', v_commits,
    'next_cursor', v_next_cursor,
    'has_more', v_has_more
  );
END;
$$;

-- 9E. Consistent Workspace Snapshot (New Device / RESYNC_REQUIRED / Post-Replace)
CREATE OR REPLACE FUNCTION public.rpc_get_workspace_snapshot()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid UUID := public.tide_actor_uid();
  v_meta public.workspace_meta%ROWTYPE;
BEGIN
  SELECT * INTO v_meta FROM public.workspace_meta WHERE user_id = v_uid;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'NOT_INITIALIZED');
  END IF;

  RETURN jsonb_build_object(
    'status', 'OK',
    'workspace_epoch', v_meta.workspace_epoch,
    'snapshot_commit_seq', v_meta.last_commit_seq,
    'account_preferences', v_meta.account_preferences,
    'tables', jsonb_build_object(
      'task_groups', COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM public.task_groups t WHERE t.user_id = v_uid), '[]'::JSONB),
      'work_items', COALESCE((SELECT jsonb_agg(to_jsonb(w)) FROM public.work_items w WHERE w.user_id = v_uid), '[]'::JSONB),
      'work_item_exceptions', COALESCE((SELECT jsonb_agg(to_jsonb(e)) FROM public.work_item_exceptions e WHERE e.user_id = v_uid), '[]'::JSONB),
      'note_groups', COALESCE((SELECT jsonb_agg(to_jsonb(ng)) FROM public.note_groups ng WHERE ng.user_id = v_uid), '[]'::JSONB),
      'quick_notes', COALESCE((SELECT jsonb_agg(to_jsonb(qn)) FROM public.quick_notes qn WHERE qn.user_id = v_uid), '[]'::JSONB),
      'projects', COALESCE((SELECT jsonb_agg(to_jsonb(p)) FROM public.projects p WHERE p.user_id = v_uid), '[]'::JSONB),
      'project_nodes', COALESCE((SELECT jsonb_agg(to_jsonb(pn)) FROM public.project_nodes pn WHERE pn.user_id = v_uid), '[]'::JSONB),
      'finance_funds', COALESCE((SELECT jsonb_agg(to_jsonb(ff)) FROM public.finance_funds ff WHERE ff.user_id = v_uid), '[]'::JSONB),
      'finance_transactions', COALESCE((SELECT jsonb_agg(to_jsonb(ft)) FROM public.finance_transactions ft WHERE ft.user_id = v_uid), '[]'::JSONB),
      'finance_monthly_budgets', COALESCE((SELECT jsonb_agg(to_jsonb(fb)) FROM public.finance_monthly_budgets fb WHERE fb.user_id = v_uid), '[]'::JSONB)
    )
  );
END;
$$;

-- Hardening: Revoke PUBLIC EXECUTE and grant only to authenticated role
REVOKE ALL ON FUNCTION public.tide_deterministic_uuid(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.tide_actor_uid() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_ensure_workspace_defaults() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_delete_task_group_atomic(UUID, TIMESTAMPTZ, INTEGER, UUID, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_replace_workspace_prototype(UUID, TIMESTAMPTZ, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_pull_changes(BIGINT, INTEGER, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_get_workspace_snapshot() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_ensure_workspace_defaults() TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_delete_task_group_atomic(UUID, TIMESTAMPTZ, INTEGER, UUID, INTEGER) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_replace_workspace_prototype(UUID, TIMESTAMPTZ, INTEGER) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_pull_changes(BIGINT, INTEGER, INTEGER) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_get_workspace_snapshot() TO authenticated;
  END IF;
END;
$$;

-- ============================================================================
-- 10. Phase 4 Planner Production Sync RPCs
--     (Upsert TaskGroup, Upsert WorkItem, Upsert Exception, Split Series,
--      Hard Delete with Cascade Tombstone, Guest Batch Import, Staged Replace)
-- ============================================================================

-- 10A. Upsert TaskGroup (create base_version=0, update/restore base_version>=1)
CREATE OR REPLACE FUNCTION public.rpc_upsert_task_group(
  p_op_id UUID,
  p_op_created_at TIMESTAMPTZ,
  p_expected_epoch INTEGER,
  p_base_version INTEGER,
  p_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid UUID := public.tide_actor_uid();
  v_meta public.workspace_meta%ROWTYPE;
  v_prev JSONB;
  v_id UUID := (p_payload->>'id')::UUID;
  v_existing public.task_groups%ROWTYPE;
  v_exists BOOLEAN := FALSE;
  v_saved public.task_groups%ROWTYPE;
  v_seq BIGINT;
  v_result JSONB;
BEGIN
  SELECT * INTO v_meta FROM public.workspace_meta WHERE user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Workspace not initialized.'; END IF;

  SELECT result_json INTO v_prev FROM public.applied_ops WHERE user_id = v_uid AND op_id = p_op_id;
  IF FOUND THEN RETURN v_prev; END IF;

  IF p_op_created_at < v_meta.min_retained_op_at THEN
    RETURN jsonb_build_object('status', 'RETRY_WINDOW_EXPIRED_RECONCILE', 'min_retained_op_at', v_meta.min_retained_op_at);
  END IF;

  IF p_expected_epoch <> v_meta.workspace_epoch THEN
    RETURN jsonb_build_object('status', 'EPOCH_MISMATCH', 'current_epoch', v_meta.workspace_epoch);
  END IF;

  SELECT * INTO v_existing FROM public.task_groups WHERE user_id = v_uid AND id = v_id FOR UPDATE;
  v_exists := FOUND;
  IF v_exists THEN
    IF v_existing.server_version <> p_base_version THEN
      RETURN jsonb_build_object(
        'status', 'CONFLICT',
        'conflict_kind', CASE WHEN v_existing.deleted_at IS NOT NULL THEN 'edit_delete' ELSE 'edit_edit' END,
        'server_version', v_existing.server_version,
        'server_snapshot', to_jsonb(v_existing)
      );
    END IF;
  ELSE
    IF p_base_version <> 0 THEN
      RETURN jsonb_build_object(
        'status', 'CONFLICT',
        'conflict_kind', 'edit_delete',
        'server_version', 0,
        'server_snapshot', NULL
      );
    END IF;
  END IF;

  v_seq := v_meta.last_commit_seq + 1;
  PERFORM set_config('tide.current_commit_seq', v_seq::text, true);
  UPDATE public.workspace_meta SET last_commit_seq = v_seq, updated_at = now() WHERE user_id = v_uid;

  IF v_exists THEN
    UPDATE public.task_groups
    SET name = btrim(p_payload->>'name'),
        color = btrim(p_payload->>'color'),
        sort_order = COALESCE((p_payload->>'sortOrder')::INT, sort_order),
        deleted_at = (p_payload->>'deletedAt')::TIMESTAMPTZ,
        delete_batch_id = NULLIF(p_payload->>'deleteBatchId', '')::UUID,
        server_version = server_version + 1,
        commit_seq = v_seq,
        updated_at = now()
    WHERE user_id = v_uid AND id = v_id
    RETURNING * INTO v_saved;
  ELSE
    INSERT INTO public.task_groups (
      id, user_id, name, color, sort_order, is_default, server_version, commit_seq, deleted_at, delete_batch_id
    )
    VALUES (
      v_id, v_uid, btrim(p_payload->>'name'), btrim(p_payload->>'color'),
      COALESCE((p_payload->>'sortOrder')::INT, 1), FALSE, 1, v_seq,
      (p_payload->>'deletedAt')::TIMESTAMPTZ,
      NULLIF(p_payload->>'deleteBatchId', '')::UUID
    )
    RETURNING * INTO v_saved;
  END IF;

  INSERT INTO public.sync_commit_log (user_id, commit_seq, command_type, op_id, entries)
  VALUES (
    v_uid, v_seq, 'upsert_task_group', p_op_id,
    jsonb_build_array(jsonb_build_object('entity_type', 'task_groups', 'op', 'upsert', 'row', to_jsonb(v_saved)))
  );

  v_result := jsonb_build_object(
    'status', 'OK',
    'commit_seq', v_seq,
    'workspace_epoch', v_meta.workspace_epoch,
    'versions', jsonb_build_object(v_saved.id::text, v_saved.server_version)
  );
  INSERT INTO public.applied_ops (user_id, op_id, command_type, result_json)
  VALUES (v_uid, p_op_id, 'upsert_task_group', v_result);

  RETURN v_result;
END;
$$;

-- 10B. Upsert WorkItem (allowlisted fields only; covers create, edit, complete, soft-delete, restore)
CREATE OR REPLACE FUNCTION public.rpc_upsert_work_item(
  p_op_id UUID,
  p_op_created_at TIMESTAMPTZ,
  p_expected_epoch INTEGER,
  p_base_version INTEGER,
  p_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid UUID := public.tide_actor_uid();
  v_meta public.workspace_meta%ROWTYPE;
  v_prev JSONB;
  v_id UUID := (p_payload->>'id')::UUID;
  v_existing public.work_items%ROWTYPE;
  v_exists BOOLEAN := FALSE;
  v_saved public.work_items%ROWTYPE;
  v_seq BIGINT;
  v_alerts TEXT[];
  v_result JSONB;
BEGIN
  SELECT * INTO v_meta FROM public.workspace_meta WHERE user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Workspace not initialized.'; END IF;

  SELECT result_json INTO v_prev FROM public.applied_ops WHERE user_id = v_uid AND op_id = p_op_id;
  IF FOUND THEN RETURN v_prev; END IF;

  IF p_op_created_at < v_meta.min_retained_op_at THEN
    RETURN jsonb_build_object('status', 'RETRY_WINDOW_EXPIRED_RECONCILE', 'min_retained_op_at', v_meta.min_retained_op_at);
  END IF;

  IF p_expected_epoch <> v_meta.workspace_epoch THEN
    RETURN jsonb_build_object('status', 'EPOCH_MISMATCH', 'current_epoch', v_meta.workspace_epoch);
  END IF;

  SELECT * INTO v_existing FROM public.work_items WHERE user_id = v_uid AND id = v_id FOR UPDATE;
  v_exists := FOUND;
  IF v_exists THEN
    IF v_existing.server_version <> p_base_version THEN
      RETURN jsonb_build_object(
        'status', 'CONFLICT',
        'conflict_kind', CASE WHEN v_existing.deleted_at IS NOT NULL THEN 'edit_delete' ELSE 'edit_edit' END,
        'server_version', v_existing.server_version,
        'server_snapshot', to_jsonb(v_existing)
      );
    END IF;
  ELSE
    IF p_base_version <> 0 THEN
      RETURN jsonb_build_object(
        'status', 'CONFLICT',
        'conflict_kind', 'edit_delete',
        'server_version', 0,
        'server_snapshot', NULL
      );
    END IF;
  END IF;

  v_alerts := COALESCE(
    ARRAY(SELECT jsonb_array_elements_text(COALESCE(p_payload->'advanceAlerts', '[]'::JSONB))),
    '{}'::TEXT[]
  );

  v_seq := v_meta.last_commit_seq + 1;
  PERFORM set_config('tide.current_commit_seq', v_seq::text, true);
  UPDATE public.workspace_meta SET last_commit_seq = v_seq, updated_at = now() WHERE user_id = v_uid;

  IF v_exists THEN
    UPDATE public.work_items
    SET kind = p_payload->>'kind',
        group_id = NULLIF(p_payload->>'groupId', '')::UUID,
        original_group_name = p_payload->>'originalGroupName',
        title = btrim(p_payload->>'title'),
        notes = COALESCE(p_payload->>'notes', ''),
        anchor_date = NULLIF(p_payload->>'anchorDate', '')::DATE,
        anchor_day = NULLIF(p_payload->>'anchorDay', '')::SMALLINT,
        due_date = NULLIF(p_payload->>'dueDate', '')::DATE,
        due_time = NULLIF(p_payload->>'dueTime', ''),
        series_end_date = NULLIF(p_payload->>'seriesEndDate', '')::DATE,
        series_root_id = NULLIF(p_payload->>'seriesRootId', '')::UUID,
        split_from_id = NULLIF(p_payload->>'splitFromId', '')::UUID,
        advance_alerts = v_alerts,
        recurrence_rule = CASE WHEN p_payload->'recurrenceRule' = 'null'::JSONB THEN NULL ELSE p_payload->'recurrenceRule' END,
        is_important = COALESCE((p_payload->>'isImportant')::BOOLEAN, FALSE),
        completed = COALESCE((p_payload->>'completed')::BOOLEAN, FALSE),
        completed_at = NULLIF(p_payload->>'completedAt', '')::TIMESTAMPTZ,
        deleted_at = NULLIF(p_payload->>'deletedAt', '')::TIMESTAMPTZ,
        delete_batch_id = NULLIF(p_payload->>'deleteBatchId', '')::UUID,
        server_version = server_version + 1,
        commit_seq = v_seq,
        updated_at = now()
    WHERE user_id = v_uid AND id = v_id
    RETURNING * INTO v_saved;
  ELSE
    INSERT INTO public.work_items (
      id, user_id, kind, group_id, original_group_name, title, notes,
      anchor_date, anchor_day, due_date, due_time, series_end_date,
      series_root_id, split_from_id, advance_alerts, recurrence_rule,
      is_important, completed, completed_at, server_version, commit_seq,
      deleted_at, delete_batch_id
    )
    VALUES (
      v_id, v_uid, p_payload->>'kind',
      NULLIF(p_payload->>'groupId', '')::UUID,
      p_payload->>'originalGroupName',
      btrim(p_payload->>'title'),
      COALESCE(p_payload->>'notes', ''),
      NULLIF(p_payload->>'anchorDate', '')::DATE,
      NULLIF(p_payload->>'anchorDay', '')::SMALLINT,
      NULLIF(p_payload->>'dueDate', '')::DATE,
      NULLIF(p_payload->>'dueTime', ''),
      NULLIF(p_payload->>'seriesEndDate', '')::DATE,
      NULLIF(p_payload->>'seriesRootId', '')::UUID,
      NULLIF(p_payload->>'splitFromId', '')::UUID,
      v_alerts,
      CASE WHEN p_payload->'recurrenceRule' = 'null'::JSONB THEN NULL ELSE p_payload->'recurrenceRule' END,
      COALESCE((p_payload->>'isImportant')::BOOLEAN, FALSE),
      COALESCE((p_payload->>'completed')::BOOLEAN, FALSE),
      NULLIF(p_payload->>'completedAt', '')::TIMESTAMPTZ,
      1, v_seq,
      NULLIF(p_payload->>'deletedAt', '')::TIMESTAMPTZ,
      NULLIF(p_payload->>'deleteBatchId', '')::UUID
    )
    RETURNING * INTO v_saved;
  END IF;

  INSERT INTO public.sync_commit_log (user_id, commit_seq, command_type, op_id, entries)
  VALUES (
    v_uid, v_seq, 'upsert_work_item', p_op_id,
    jsonb_build_array(jsonb_build_object('entity_type', 'work_items', 'op', 'upsert', 'row', to_jsonb(v_saved)))
  );

  v_result := jsonb_build_object(
    'status', 'OK',
    'commit_seq', v_seq,
    'workspace_epoch', v_meta.workspace_epoch,
    'versions', jsonb_build_object(v_saved.id::text, v_saved.server_version)
  );
  INSERT INTO public.applied_ops (user_id, op_id, command_type, result_json)
  VALUES (v_uid, p_op_id, 'upsert_work_item', v_result);

  RETURN v_result;
END;
$$;

-- 10C. Upsert WorkItemException ("Chỉ lần này": edit/complete/skip)
CREATE OR REPLACE FUNCTION public.rpc_upsert_work_item_exception(
  p_op_id UUID,
  p_op_created_at TIMESTAMPTZ,
  p_expected_epoch INTEGER,
  p_base_version INTEGER,
  p_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid UUID := public.tide_actor_uid();
  v_meta public.workspace_meta%ROWTYPE;
  v_prev JSONB;
  v_id UUID := (p_payload->>'id')::UUID;
  v_work_item_id UUID := (p_payload->>'workItemId')::UUID;
  v_occ_date DATE := (p_payload->>'occurrenceDate')::DATE;
  v_existing public.work_item_exceptions%ROWTYPE;
  v_exists BOOLEAN := FALSE;
  v_saved public.work_item_exceptions%ROWTYPE;
  v_seq BIGINT;
  v_result JSONB;
BEGIN
  SELECT * INTO v_meta FROM public.workspace_meta WHERE user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Workspace not initialized.'; END IF;

  SELECT result_json INTO v_prev FROM public.applied_ops WHERE user_id = v_uid AND op_id = p_op_id;
  IF FOUND THEN RETURN v_prev; END IF;

  IF p_op_created_at < v_meta.min_retained_op_at THEN
    RETURN jsonb_build_object('status', 'RETRY_WINDOW_EXPIRED_RECONCILE', 'min_retained_op_at', v_meta.min_retained_op_at);
  END IF;

  IF p_expected_epoch <> v_meta.workspace_epoch THEN
    RETURN jsonb_build_object('status', 'EPOCH_MISMATCH', 'current_epoch', v_meta.workspace_epoch);
  END IF;

  SELECT * INTO v_existing
  FROM public.work_item_exceptions
  WHERE user_id = v_uid AND work_item_id = v_work_item_id AND occurrence_date = v_occ_date
  FOR UPDATE;
  v_exists := FOUND;

  IF v_exists THEN
    IF v_existing.server_version <> p_base_version THEN
      RETURN jsonb_build_object(
        'status', 'CONFLICT',
        'conflict_kind', 'edit_edit',
        'server_version', v_existing.server_version,
        'server_snapshot', to_jsonb(v_existing)
      );
    END IF;
  ELSIF p_base_version <> 0 THEN
    RETURN jsonb_build_object('status', 'CONFLICT', 'conflict_kind', 'edit_delete', 'server_version', 0, 'server_snapshot', NULL);
  END IF;

  v_seq := v_meta.last_commit_seq + 1;
  PERFORM set_config('tide.current_commit_seq', v_seq::text, true);
  UPDATE public.workspace_meta SET last_commit_seq = v_seq, updated_at = now() WHERE user_id = v_uid;

  IF v_exists THEN
    UPDATE public.work_item_exceptions
    SET is_skipped = COALESCE((p_payload->>'isSkipped')::BOOLEAN, FALSE),
        completed = COALESCE((p_payload->>'completed')::BOOLEAN, FALSE),
        completed_at = NULLIF(p_payload->>'completedAt', '')::TIMESTAMPTZ,
        override_title = NULLIF(btrim(COALESCE(p_payload->>'overrideTitle', '')), ''),
        override_notes = p_payload->>'overrideNotes',
        override_due_date = NULLIF(p_payload->>'overrideDueDate', '')::DATE,
        override_due_time = NULLIF(p_payload->>'overrideDueTime', ''),
        override_is_important = CASE WHEN p_payload->'overrideIsImportant' = 'null'::JSONB THEN NULL ELSE (p_payload->>'overrideIsImportant')::BOOLEAN END,
        server_version = server_version + 1,
        commit_seq = v_seq,
        updated_at = now()
    WHERE user_id = v_uid AND id = v_existing.id
    RETURNING * INTO v_saved;
  ELSE
    INSERT INTO public.work_item_exceptions (
      id, user_id, work_item_id, occurrence_date, is_skipped, completed, completed_at,
      override_title, override_notes, override_due_date, override_due_time, override_is_important,
      server_version, commit_seq
    )
    VALUES (
      v_id, v_uid, v_work_item_id, v_occ_date,
      COALESCE((p_payload->>'isSkipped')::BOOLEAN, FALSE),
      COALESCE((p_payload->>'completed')::BOOLEAN, FALSE),
      NULLIF(p_payload->>'completedAt', '')::TIMESTAMPTZ,
      NULLIF(btrim(COALESCE(p_payload->>'overrideTitle', '')), ''),
      p_payload->>'overrideNotes',
      NULLIF(p_payload->>'overrideDueDate', '')::DATE,
      NULLIF(p_payload->>'overrideDueTime', ''),
      CASE WHEN p_payload->'overrideIsImportant' = 'null'::JSONB THEN NULL ELSE (p_payload->>'overrideIsImportant')::BOOLEAN END,
      1, v_seq
    )
    RETURNING * INTO v_saved;
  END IF;

  INSERT INTO public.sync_commit_log (user_id, commit_seq, command_type, op_id, entries)
  VALUES (
    v_uid, v_seq, 'upsert_work_item_exception', p_op_id,
    jsonb_build_array(jsonb_build_object('entity_type', 'work_item_exceptions', 'op', 'upsert', 'row', to_jsonb(v_saved)))
  );

  v_result := jsonb_build_object(
    'status', 'OK',
    'commit_seq', v_seq,
    'workspace_epoch', v_meta.workspace_epoch,
    'versions', jsonb_build_object(v_saved.id::text, v_saved.server_version)
  );
  INSERT INTO public.applied_ops (user_id, op_id, command_type, result_json)
  VALUES (v_uid, p_op_id, 'upsert_work_item_exception', v_result);

  RETURN v_result;
END;
$$;

-- 10D. Staged Large Backup Upload (Ownership + <= 10MB + Completeness + Late-Chunk Lock)
CREATE OR REPLACE FUNCTION public.rpc_stage_replace_chunk(
  p_upload_id UUID,
  p_expected_chunks INTEGER,
  p_chunk_index INTEGER,
  p_payload TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid UUID := public.tide_actor_uid();
  v_session public.backup_upload_sessions%ROWTYPE;
  v_bytes INTEGER := octet_length(p_payload);
BEGIN
  IF p_chunk_index < 0 OR p_chunk_index >= p_expected_chunks THEN
    RAISE EXCEPTION 'Invalid chunk index % for expected_chunks %.', p_chunk_index, p_expected_chunks;
  END IF;

  INSERT INTO public.backup_upload_sessions (upload_id, user_id, expected_chunks, total_bytes, status)
  VALUES (p_upload_id, v_uid, p_expected_chunks, 0, 'open')
  ON CONFLICT (upload_id) DO NOTHING;

  SELECT * INTO v_session FROM public.backup_upload_sessions WHERE upload_id = p_upload_id FOR UPDATE;
  IF v_session.user_id <> v_uid THEN
    RAISE EXCEPTION 'Upload session does not belong to current user.' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_session.status <> 'open' THEN
    RETURN jsonb_build_object('status', 'LATE_CHUNK_REJECTED', 'session_status', v_session.status);
  END IF;

  IF (v_session.total_bytes + v_bytes) > 10485760 THEN
    RAISE EXCEPTION 'Staged backup exceeds 10 MB limit.' USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.backup_staging_chunks (upload_id, user_id, chunk_index, payload, byte_length)
  VALUES (p_upload_id, v_uid, p_chunk_index, p_payload, v_bytes)
  ON CONFLICT (upload_id, chunk_index) DO UPDATE
    SET payload = EXCLUDED.payload, byte_length = EXCLUDED.byte_length;

  UPDATE public.backup_upload_sessions
  SET total_bytes = (SELECT COALESCE(SUM(byte_length), 0) FROM public.backup_staging_chunks WHERE upload_id = p_upload_id)
  WHERE upload_id = p_upload_id
  RETURNING * INTO v_session;

  RETURN jsonb_build_object(
    'status', 'OK',
    'chunk_index', p_chunk_index,
    'total_bytes', v_session.total_bytes
  );
END;
$$;

-- Hardening for Phase 4 RPCs
REVOKE ALL ON FUNCTION public.rpc_upsert_task_group(UUID, TIMESTAMPTZ, INTEGER, INTEGER, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_upsert_work_item(UUID, TIMESTAMPTZ, INTEGER, INTEGER, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_upsert_work_item_exception(UUID, TIMESTAMPTZ, INTEGER, INTEGER, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_stage_replace_chunk(UUID, INTEGER, INTEGER, TEXT) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_upsert_task_group(UUID, TIMESTAMPTZ, INTEGER, INTEGER, JSONB) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_upsert_work_item(UUID, TIMESTAMPTZ, INTEGER, INTEGER, JSONB) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_upsert_work_item_exception(UUID, TIMESTAMPTZ, INTEGER, INTEGER, JSONB) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_stage_replace_chunk(UUID, INTEGER, INTEGER, TEXT) TO authenticated;
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 11. Anonymous Public Feedback Wall (v2: Like/Dislike + Admin Delete)
-- ----------------------------------------------------------------------------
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

REVOKE ALL ON TABLE public.public_feedback_reactions FROM PUBLIC;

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

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    GRANT SELECT, INSERT ON TABLE public.public_feedback TO anon;
    REVOKE ALL ON TABLE public.public_feedback_reactions FROM anon;
    GRANT EXECUTE ON FUNCTION public.rpc_list_public_feedback(INTEGER) TO anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT, INSERT, DELETE ON TABLE public.public_feedback TO authenticated;
    REVOKE ALL ON TABLE public.public_feedback_reactions FROM authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_list_public_feedback(INTEGER) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_toggle_feedback_reaction(UUID, SMALLINT) TO authenticated;
  END IF;
END;
$$;
