-- ============================================================================
-- Tide PostgreSQL / Supabase Full Verification Script (v4.2)
-- Safe to run on Supabase SQL Editor OR psql — ends with ROLLBACK so zero test
-- data is left behind!
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_user UUID := '11111111-1111-4111-8111-111111111111';
  v_init JSONB;
  v_def_task_group UUID;
  v_custom_group UUID := '22222222-2222-4222-8222-222222222222';
  v_task_a UUID := '33333333-3333-4333-8333-333333333333';
  v_ex_a UUID := '33333333-3333-4333-8333-333333333334';
  v_op_delete UUID := '44444444-4444-4444-8444-444444444444';
  v_op_replace UUID := '55555555-5555-4555-8555-555555555555';
  v_op_stale UUID := '66666666-6666-4666-8666-666666666666';
  v_res1 JSONB;
  v_res2 JSONB;
  v_pull JSONB;
  v_snap JSONB;
  v_rls_missing INT;
  v_direct_write_grants INT;
  v_trigger_count INT;
BEGIN
  -- 0. Verify RLS, direct-write revocation, and required triggers are installed
  SELECT COUNT(*) INTO v_rls_missing
  FROM pg_tables
  WHERE schemaname = 'public'
    AND tablename IN (
      'workspace_meta', 'task_groups', 'note_groups', 'work_items', 'work_item_exceptions',
      'quick_notes', 'projects', 'project_nodes',
      'finance_funds', 'finance_transactions', 'finance_monthly_budgets',
      'sync_commit_log', 'sync_tombstones', 'applied_ops',
      'backup_upload_sessions', 'backup_staging_chunks'
    )
    AND rowsecurity IS NOT TRUE;
  ASSERT v_rls_missing = 0, format('Expected RLS enabled on all 16 tables, missing: %s', v_rls_missing);

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    SELECT COUNT(*) INTO v_direct_write_grants
    FROM information_schema.role_table_grants
    WHERE grantee = 'authenticated'
      AND table_schema = 'public'
      AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE')
      AND table_name IN (
        'workspace_meta', 'task_groups', 'note_groups', 'work_items', 'work_item_exceptions',
        'quick_notes', 'projects', 'project_nodes',
        'finance_funds', 'finance_transactions', 'finance_monthly_budgets'
      );
    ASSERT v_direct_write_grants = 0,
      format('authenticated role must have 0 direct INSERT/UPDATE/DELETE grants, found: %s', v_direct_write_grants);
  END IF;

  SELECT COUNT(*) INTO v_trigger_count
  FROM pg_trigger
  WHERE NOT tgisinternal
    AND tgname IN (
      'protect_default_task_group',
      'protect_default_note_group',
      'prevent_project_node_cycle',
      'validate_finance_refund',
      'emit_tombstone_work_items',
      'emit_tombstone_project_nodes'
    );
  ASSERT v_trigger_count = 6, format('Expected 6 core integrity/tombstone triggers, found: %s', v_trigger_count);

  PERFORM set_config('request.jwt.claim.sub', v_user::text, true);

  -- 1. Idempotent deterministic default group init
  v_init := public.rpc_ensure_workspace_defaults();
  v_def_task_group := (v_init->>'default_task_group_id')::UUID;
  ASSERT (public.rpc_ensure_workspace_defaults()->>'default_task_group_id')::UUID = v_def_task_group,
    'Default group UUID must be deterministic across concurrent calls';

  -- 2. Create custom group & recurring work_item via hardened RPCs (base_version = 0 -> server_version = 1)
  v_res1 := public.rpc_upsert_task_group(
    gen_random_uuid(), now(), 1, 0,
    jsonb_build_object('id', v_custom_group, 'name', 'Du lịch', 'color', '#0ea5e9', 'sortOrder', 1)
  );
  ASSERT v_res1->>'status' = 'OK' AND (v_res1->'versions'->>(v_custom_group::text))::INT = 1,
    'rpc_upsert_task_group create must return OK with server_version = 1';

  v_res1 := public.rpc_upsert_work_item(
    gen_random_uuid(), now(), 1, 0,
    jsonb_build_object(
      'id', v_task_a, 'kind', 'task', 'groupId', v_custom_group,
      'title', 'Đặt vé tàu', 'notes', '', 'anchorDate', '2026-12-03', 'anchorDay', 3,
      'dueDate', '2026-12-03', 'recurrenceRule', jsonb_build_object('freq', 'daily', 'interval', 1)
    )
  );
  ASSERT v_res1->>'status' = 'OK' AND (v_res1->'versions'->>(v_task_a::text))::INT = 1,
    'rpc_upsert_work_item create must return OK with server_version = 1';

  -- Per-occurrence exception ("Chỉ lần này")
  v_res1 := public.rpc_upsert_work_item_exception(
    gen_random_uuid(), now(), 1, 0,
    jsonb_build_object(
      'id', v_ex_a, 'workItemId', v_task_a, 'occurrenceDate', '2026-12-04',
      'isSkipped', false, 'completed', true, 'overrideTitle', 'Đặt vé khứ hồi'
    )
  );
  ASSERT v_res1->>'status' = 'OK', 'rpc_upsert_work_item_exception must return OK';

  -- Version conflict check (stale base_version = 0 on existing v1 work_item)
  v_res1 := public.rpc_upsert_work_item(
    gen_random_uuid(), now(), 1, 0,
    jsonb_build_object('id', v_task_a, 'kind', 'task', 'groupId', v_custom_group, 'title', 'Stale edit')
  );
  ASSERT v_res1->>'status' = 'CONFLICT' AND v_res1->>'conflict_kind' = 'edit_edit',
    'Stale base_version must return edit_edit CONFLICT';

  -- 3. Atomic batch delete group -> reassigns child & logs BOTH in 1 commit_seq
  v_res1 := public.rpc_delete_task_group_atomic(v_op_delete, now(), 1, v_custom_group, 1);
  ASSERT v_res1->>'status' = 'OK', 'Expected OK on atomic group delete';

  -- Retry same op_id returns exact stored result without incrementing commit_seq
  v_res2 := public.rpc_delete_task_group_atomic(v_op_delete, now(), 1, v_custom_group, 1);
  ASSERT v_res2 = v_res1, 'Retry with same op_id must be strictly idempotent';

  -- 4. Pull from immutable sync_commit_log preserves FULL batch even if task is later updated
  UPDATE public.work_items SET title = 'Đặt vé máy bay', commit_seq = 99 WHERE id = v_task_a;
  v_pull := public.rpc_pull_changes(3, 1, 50);
  ASSERT v_pull->>'status' = 'OK', 'Expected OK on pull';
  ASSERT jsonb_array_length(v_pull->'commits'->0->'entries') = 2,
    'Immutable commit log must still contain both reassigned task and deleted group';

  -- 5. Replace workspace increments epoch; retrying SAME op_id returns OK (not EPOCH_MISMATCH!)
  v_res1 := public.rpc_replace_workspace_prototype(v_op_replace, now(), 1);
  ASSERT v_res1->>'status' = 'OK' AND (v_res1->>'workspace_epoch')::INT = 2,
    'Replace must increment workspace_epoch to 2';

  v_res2 := public.rpc_replace_workspace_prototype(v_op_replace, now(), 1);
  ASSERT v_res2->>'status' = 'OK' AND (v_res2->>'workspace_epoch')::INT = 2,
    'Retrying Replace op_id after dropped HTTP response must return OK, not EPOCH_MISMATCH';

  -- 6. Different op_id with old epoch 1 MUST receive EPOCH_MISMATCH
  v_res1 := public.rpc_delete_task_group_atomic(v_op_stale, now(), 1, v_custom_group, 2);
  ASSERT v_res1->>'status' = 'EPOCH_MISMATCH' AND (v_res1->>'current_epoch')::INT = 2,
    'Stale command from epoch 1 must be blocked with EPOCH_MISMATCH';

  -- 7. Expired retry window returns RETRY_WINDOW_EXPIRED_RECONCILE before mutating
  v_res1 := public.rpc_delete_task_group_atomic(gen_random_uuid(), now() - INTERVAL '45 days', 2, v_custom_group, 2);
  ASSERT v_res1->>'status' = 'RETRY_WINDOW_EXPIRED_RECONCILE',
    'Expired retry op must return RETRY_WINDOW_EXPIRED_RECONCILE';

  -- 8. Consistent snapshot endpoint returns current epoch & full tables
  v_snap := public.rpc_get_workspace_snapshot();
  ASSERT v_snap->>'status' = 'OK' AND (v_snap->>'workspace_epoch')::INT = 2,
    'Snapshot must return current epoch and full tables';

  RAISE NOTICE 'ALL TIDE POSTGRES SECURITY, INTEGRITY & SYNC ASSERTIONS PASSED.';
END;
$$;

ROLLBACK;
