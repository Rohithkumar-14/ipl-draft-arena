-- ============================================================================
-- IPL DRAFT ARENA — Custom Batting Order & Position Management Migration
-- File: supabase/migrations/20261228_custom_batting_order.sql
--
-- Safe, idempotent, non-destructive migration:
--   1. Adds nullable `batting_position` (1–11) to `public.team_selections`
--      keeping it strictly separate from `pick_number` and `pick_order`.
--   2. Adds a partial UNIQUE index for regular XI positions ONLY, so the
--      Impact Player can store an optional planned batting position without
--      colliding with or corrupting the regular XI (1–11).
--   3. Ensures `team_selections` publishes UPDATE events via Supabase Realtime.
--   4. Adds atomic, race-safe, RLS-respecting RPC functions:
--        - select_draft_player_with_position
--        - move_batting_position
--        - swap_batting_positions
--        - reorder_batting_order
--        - set_impact_batting_position
--
-- SUPERSEDED LOCAL DRAFT: do not apply this file. It calls the ambiguous
-- select_draft_player() RPC without a room ID. Use the ordered replacement
-- migration 20261228053200_room_scoped_draft_and_batting_order.sql instead.
-- Does NOT modify existing player data, tables, or weaken RLS policies.
-- ============================================================================

BEGIN;

-- 1. Dedicated batting_position column (separate from draft pick_number / pick_order)
ALTER TABLE public.team_selections
  ADD COLUMN IF NOT EXISTS batting_position smallint NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'team_selections_batting_position_check'
      AND conrelid = 'public.team_selections'::regclass
  ) THEN
    ALTER TABLE public.team_selections
      ADD CONSTRAINT team_selections_batting_position_check
      CHECK (batting_position IS NULL OR (batting_position >= 1 AND batting_position <= 11));
  END IF;
END $$;

-- 2. Uniqueness within each team's REGULAR XI only.
--    Impact Players live on selection_type = 'impact' and never collide with regular XI 1–11.
CREATE UNIQUE INDEX IF NOT EXISTS team_selections_unique_regular_batting_pos
  ON public.team_selections (room_id, user_id, batting_position)
  WHERE selection_type = 'regular' AND batting_position IS NOT NULL;

-- 3. Helpful index for fast lineup queries
CREATE INDEX IF NOT EXISTS team_selections_room_user_pos_idx
  ON public.team_selections (room_id, user_id, selection_type, batting_position);

-- 4. Ensure Realtime publishes UPDATE events on team_selections (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'team_selections'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.team_selections;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- HELPER: Internal atomic insertion / shift logic for a regular XI player.
-- Assumes caller ALREADY holds row locks (FOR UPDATE) on the team's regular rows.
-- Strategies:
--   'shift': If target is occupied, shifts the contiguous occupied block down
--            by +1 slot. Rejects cleanly if position 11 would overflow!
--   'swap':  Swaps with the occupant at target (or places directly if empty).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._apply_regular_batting_position(
  p_room_id uuid,
  p_user_id uuid,
  p_selection_id uuid,
  p_target_pos smallint,
  p_strategy text DEFAULT 'shift'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_pos smallint;
  v_occupant_id uuid;
  v_block_end smallint;
  v_cursor smallint;
BEGIN
  IF p_target_pos IS NULL OR p_target_pos < 1 OR p_target_pos > 11 THEN
    RAISE EXCEPTION 'Batting position must be between 1 and 11';
  END IF;

  IF p_strategy NOT IN ('shift', 'swap') THEN
    RAISE EXCEPTION 'Invalid placement strategy. Use shift or swap';
  END IF;

  -- Lock ALL regular XI rows for this user in this room to prevent race conditions
  PERFORM 1
  FROM public.team_selections
  WHERE room_id = p_room_id
    AND user_id = p_user_id
    AND selection_type = 'regular'
  FOR UPDATE;

  SELECT batting_position INTO v_old_pos
  FROM public.team_selections
  WHERE id = p_selection_id
    AND room_id = p_room_id
    AND user_id = p_user_id
    AND selection_type = 'regular';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player selection not found in your regular XI';
  END IF;

  -- Already at target position
  IF v_old_pos = p_target_pos THEN
    RETURN;
  END IF;

  -- Check current occupant of target slot (excluding self)
  SELECT id INTO v_occupant_id
  FROM public.team_selections
  WHERE room_id = p_room_id
    AND user_id = p_user_id
    AND selection_type = 'regular'
    AND batting_position = p_target_pos
    AND id <> p_selection_id;

  -- Empty slot: place directly
  IF v_occupant_id IS NULL THEN
    UPDATE public.team_selections
    SET batting_position = p_target_pos
    WHERE id = p_selection_id;
    RETURN;
  END IF;

  -- Explicit SWAP strategy
  IF p_strategy = 'swap' THEN
    -- Move target occupant aside (NULL temporarily satisfies partial unique index)
    UPDATE public.team_selections
    SET batting_position = NULL
    WHERE id = v_occupant_id;

    UPDATE public.team_selections
    SET batting_position = p_target_pos
    WHERE id = p_selection_id;

    -- If the incoming player had no prior slot (initial draft pick), place the
    -- displaced player into the first available empty slot (1–11) so no player
    -- is ever left unassigned!
    IF v_old_pos IS NULL THEN
      SELECT gs INTO v_cursor
      FROM generate_series(1, 11) AS gs
      WHERE NOT EXISTS (
        SELECT 1
        FROM public.team_selections
        WHERE room_id = p_room_id
          AND user_id = p_user_id
          AND selection_type = 'regular'
          AND batting_position = gs
      )
      ORDER BY gs
      LIMIT 1;

      UPDATE public.team_selections
      SET batting_position = v_cursor
      WHERE id = v_occupant_id;
    ELSE
      UPDATE public.team_selections
      SET batting_position = v_old_pos
      WHERE id = v_occupant_id;
    END IF;

    RETURN;
  END IF;

  -- SHIFT strategy
  IF v_old_pos IS NULL THEN
    -- Inserting a player with NO previous position into occupied slot `p_target_pos`:
    -- Find end of the contiguous occupied block starting at p_target_pos.
    v_block_end := p_target_pos;
    WHILE v_block_end < 11 AND EXISTS (
      SELECT 1
      FROM public.team_selections
      WHERE room_id = p_room_id
        AND user_id = p_user_id
        AND selection_type = 'regular'
        AND batting_position = v_block_end + 1
        AND id <> p_selection_id
    ) LOOP
      v_block_end := v_block_end + 1;
    END LOOP;

    -- If the contiguous block reaches position 11, shifting down would overflow beyond 11!
    IF v_block_end = 11 THEN
      RAISE EXCEPTION 'Cannot insert at No. % because position 11 is occupied and shifting would push a player beyond No. 11. Choose an empty position or use Swap instead.', p_target_pos;
    END IF;

    -- Clear self just in case, then shift block [p_target_pos .. v_block_end] down by +1
    -- in descending order so no transient duplicate occurs.
    FOR v_cursor IN REVERSE v_block_end..p_target_pos LOOP
      UPDATE public.team_selections
      SET batting_position = v_cursor + 1
      WHERE room_id = p_room_id
        AND user_id = p_user_id
        AND selection_type = 'regular'
        AND batting_position = v_cursor
        AND id <> p_selection_id;
    END LOOP;

    UPDATE public.team_selections
    SET batting_position = p_target_pos
    WHERE id = p_selection_id;
    RETURN;
  END IF;

  -- Reordering an ALREADY-positioned player (`v_old_pos` -> `p_target_pos`) using shift:
  -- Temporarily vacate moving player's slot (NULL is exempt from partial unique index).
  UPDATE public.team_selections
  SET batting_position = NULL
  WHERE id = p_selection_id;

  IF p_target_pos < v_old_pos THEN
    -- Moving UP (e.g. No. 5 -> No. 2): shift [p_target_pos .. v_old_pos - 1] down by +1 (descending)
    FOR v_cursor IN REVERSE (v_old_pos - 1)..p_target_pos LOOP
      UPDATE public.team_selections
      SET batting_position = v_cursor + 1
      WHERE room_id = p_room_id
        AND user_id = p_user_id
        AND selection_type = 'regular'
        AND batting_position = v_cursor;
    END LOOP;
  ELSE
    -- Moving DOWN (e.g. No. 2 -> No. 5): shift [v_old_pos + 1 .. p_target_pos] up by -1 (ascending)
    FOR v_cursor IN (v_old_pos + 1)..p_target_pos LOOP
      UPDATE public.team_selections
      SET batting_position = v_cursor - 1
      WHERE room_id = p_room_id
        AND user_id = p_user_id
        AND selection_type = 'regular'
        AND batting_position = v_cursor;
    END LOOP;
  END IF;

  UPDATE public.team_selections
  SET batting_position = p_target_pos
  WHERE id = p_selection_id;
END;
$$;

REVOKE ALL ON FUNCTION public._apply_regular_batting_position(uuid, uuid, uuid, smallint, text) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- RPC 1: select_draft_player_with_position
-- Atomically drafts a player using the existing select_draft_player() RPC AND
-- assigns their custom batting position (1–11). If position placement fails
-- (e.g. position 11 overflow), the entire transaction rolls back cleanly!
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.select_draft_player_with_position(
  p_player_id uuid,
  p_batting_position smallint DEFAULT NULL,
  p_strategy text DEFAULT 'shift'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_pick_res jsonb;
  v_sel_row public.team_selections%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- Reuse existing backend RPC for ALL turn, eligibility, uniqueness & phase rules
  v_pick_res := public.select_draft_player(p_player_id);

  -- Locate the newly created selection row owned by this user
  SELECT * INTO v_sel_row
  FROM public.team_selections
  WHERE user_id = v_user_id
    AND player_id = p_player_id
  ORDER BY created_at DESC, pick_order DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Could not locate newly drafted selection row';
  END IF;

  IF v_sel_row.selection_type = 'regular' THEN
    IF p_batting_position IS NULL THEN
      RAISE EXCEPTION 'Choose a batting position from No. 1 to No. 11';
    END IF;
    PERFORM public._apply_regular_batting_position(
      v_sel_row.room_id,
      v_user_id,
      v_sel_row.id,
      p_batting_position,
      COALESCE(p_strategy, 'shift')
    );
  ELSE
    -- Impact Player: optional planned batting position (does NOT affect regular XI!)
    IF p_batting_position IS NOT NULL THEN
      IF p_batting_position < 1 OR p_batting_position > 11 THEN
        RAISE EXCEPTION 'Impact Player planned batting position must be between 1 and 11';
      END IF;
      UPDATE public.team_selections
      SET batting_position = p_batting_position
      WHERE id = v_sel_row.id;
    END IF;
  END IF;

  RETURN v_pick_res || jsonb_build_object(
    'selection_id', v_sel_row.id,
    'room_id', v_sel_row.room_id,
    'batting_position', p_batting_position,
    'strategy', COALESCE(p_strategy, 'shift')
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.select_draft_player_with_position(uuid, smallint, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- RPC 2: move_batting_position
-- Moves/inserts or swaps one of the caller's own players to a target position (1–11).
-- Works during drafting AND after completion so managers can finalize their lineup.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.move_batting_position(
  p_room_id uuid,
  p_player_id uuid,
  p_target_position smallint,
  p_strategy text DEFAULT 'shift'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_room_status text;
  v_sel_row public.team_selections%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT status INTO v_room_status
  FROM public.rooms
  WHERE id = p_room_id;

  IF v_room_status IS NULL OR v_room_status NOT IN ('drafting', 'completed') THEN
    RAISE EXCEPTION 'Batting order can only be changed during or after the draft';
  END IF;

  SELECT * INTO v_sel_row
  FROM public.team_selections
  WHERE room_id = p_room_id
    AND user_id = v_user_id
    AND player_id = p_player_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'You can only rearrange players on your own team';
  END IF;

  IF v_sel_row.selection_type = 'impact' THEN
    IF p_target_position IS NOT NULL AND (p_target_position < 1 OR p_target_position > 11) THEN
      RAISE EXCEPTION 'Impact Player planned batting position must be between 1 and 11';
    END IF;
    UPDATE public.team_selections
    SET batting_position = p_target_position
    WHERE id = v_sel_row.id;

    RETURN jsonb_build_object(
      'updated', true,
      'selection_type', 'impact',
      'player_id', p_player_id,
      'batting_position', p_target_position
    );
  END IF;

  PERFORM public._apply_regular_batting_position(
    p_room_id,
    v_user_id,
    v_sel_row.id,
    p_target_position,
    COALESCE(p_strategy, 'shift')
  );

  RETURN jsonb_build_object(
    'updated', true,
    'selection_type', 'regular',
    'player_id', p_player_id,
    'batting_position', p_target_position,
    'strategy', COALESCE(p_strategy, 'shift')
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.move_batting_position(uuid, uuid, smallint, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- RPC 3: swap_batting_positions
-- Atomically swaps batting positions of two regular XI players on caller's team.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.swap_batting_positions(
  p_room_id uuid,
  p_player_a_id uuid,
  p_player_b_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_row_a public.team_selections%ROWTYPE;
  v_row_b public.team_selections%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_player_a_id = p_player_b_id THEN
    RAISE EXCEPTION 'Select two different players to swap';
  END IF;

  PERFORM 1
  FROM public.team_selections
  WHERE room_id = p_room_id
    AND user_id = v_user_id
    AND selection_type = 'regular'
  FOR UPDATE;

  SELECT * INTO v_row_a
  FROM public.team_selections
  WHERE room_id = p_room_id
    AND user_id = v_user_id
    AND player_id = p_player_a_id
    AND selection_type = 'regular';

  SELECT * INTO v_row_b
  FROM public.team_selections
  WHERE room_id = p_room_id
    AND user_id = v_user_id
    AND player_id = p_player_b_id
    AND selection_type = 'regular';

  IF v_row_a.id IS NULL OR v_row_b.id IS NULL THEN
    RAISE EXCEPTION 'Both players must be in your regular XI to swap positions';
  END IF;

  -- Swap via NULL to satisfy unique index safely
  UPDATE public.team_selections SET batting_position = NULL WHERE id = v_row_a.id;
  UPDATE public.team_selections SET batting_position = v_row_a.batting_position WHERE id = v_row_b.id;
  UPDATE public.team_selections SET batting_position = v_row_b.batting_position WHERE id = v_row_a.id;

  RETURN jsonb_build_object(
    'swapped', true,
    'player_a_id', p_player_a_id,
    'player_a_pos', v_row_b.batting_position,
    'player_b_id', p_player_b_id,
    'player_b_pos', v_row_a.batting_position
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.swap_batting_positions(uuid, uuid, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- RPC 4: set_impact_batting_position
-- Assigns or clears the Impact Player's planned batting position (1–11)
-- WITHOUT modifying the regular XI's batting order.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_impact_batting_position(
  p_room_id uuid,
  p_batting_position smallint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_batting_position IS NOT NULL AND (p_batting_position < 1 OR p_batting_position > 11) THEN
    RAISE EXCEPTION 'Impact Player batting position must be between 1 and 11';
  END IF;

  UPDATE public.team_selections
  SET batting_position = p_batting_position
  WHERE room_id = p_room_id
    AND user_id = v_user_id
    AND selection_type = 'impact'
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'You have not selected an Impact Player yet';
  END IF;

  RETURN jsonb_build_object(
    'updated', true,
    'selection_type', 'impact',
    'batting_position', p_batting_position
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_impact_batting_position(uuid, smallint) TO authenticated;

-- ----------------------------------------------------------------------------
-- RPC 5: reorder_batting_order
-- Atomically applies a full ordered list of regular XI positions (for drag-and-drop).
-- Expects JSON array: [{"player_id": "<uuid>", "batting_position": 1}, ...]
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reorder_batting_order(
  p_room_id uuid,
  p_order jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_expected_count integer;
  v_given_count integer;
  v_distinct_players integer;
  v_distinct_positions integer;
  v_item jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_order IS NULL OR jsonb_typeof(p_order) <> 'array' THEN
    RAISE EXCEPTION 'Order payload must be a JSON array';
  END IF;

  PERFORM 1
  FROM public.team_selections
  WHERE room_id = p_room_id
    AND user_id = v_user_id
    AND selection_type = 'regular'
  FOR UPDATE;

  SELECT count(*) INTO v_expected_count
  FROM public.team_selections
  WHERE room_id = p_room_id
    AND user_id = v_user_id
    AND selection_type = 'regular';

  SELECT
    count(*),
    count(DISTINCT (elem->>'player_id')::uuid),
    count(DISTINCT (elem->>'batting_position')::smallint)
  INTO v_given_count, v_distinct_players, v_distinct_positions
  FROM jsonb_array_elements(p_order) AS elem;

  IF v_given_count <> v_expected_count OR v_distinct_players <> v_expected_count OR v_distinct_positions <> v_expected_count THEN
    RAISE EXCEPTION 'Invalid batting order: every regular XI player must have a unique position between 1 and 11';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_order) AS elem
    WHERE (elem->>'batting_position')::smallint < 1
       OR (elem->>'batting_position')::smallint > 11
  ) THEN
    RAISE EXCEPTION 'All batting positions must be between 1 and 11';
  END IF;

  -- Clear current regular positions atomically before writing final positions
  UPDATE public.team_selections
  SET batting_position = NULL
  WHERE room_id = p_room_id
    AND user_id = v_user_id
    AND selection_type = 'regular';

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_order) LOOP
    UPDATE public.team_selections
    SET batting_position = (v_item->>'batting_position')::smallint
    WHERE room_id = p_room_id
      AND user_id = v_user_id
      AND selection_type = 'regular'
      AND player_id = (v_item->>'player_id')::uuid;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Player % does not belong to your regular XI', (v_item->>'player_id');
    END IF;
  END LOOP;

  RETURN jsonb_build_object('reordered', true, 'count', v_given_count);
END;
$$;

GRANT EXECUTE ON FUNCTION public.reorder_batting_order(uuid, jsonb) TO authenticated;

COMMIT;

-- ============================================================================
-- OPTIONAL: Prevent undo after draft completion (flagged during QA audit).
-- Review your existing public.undo_latest_draft_pick() body and add:
--   IF v_room.status <> 'drafting' THEN
--     RAISE EXCEPTION 'Draft is already completed';
--   END IF;
-- ============================================================================
