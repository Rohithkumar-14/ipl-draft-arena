-- Room-scoped draft picker, undo, join validation and custom batting order.
-- This migration supersedes the un-deployed local batting-order drafts. It
-- does not drop tables or rewrite existing selections.

BEGIN;

DO $preflight$
DECLARE
  v_missing text[] := ARRAY[]::text[];
  v_result text;
BEGIN
  IF pg_catalog.to_regclass('public.rooms') IS NULL THEN v_missing := pg_catalog.array_append(v_missing, 'public.rooms'); END IF;
  IF pg_catalog.to_regclass('public.room_members') IS NULL THEN v_missing := pg_catalog.array_append(v_missing, 'public.room_members'); END IF;
  IF pg_catalog.to_regclass('public.team_selections') IS NULL THEN v_missing := pg_catalog.array_append(v_missing, 'public.team_selections'); END IF;
  IF pg_catalog.to_regclass('public.player_franchises') IS NULL THEN v_missing := pg_catalog.array_append(v_missing, 'public.player_franchises'); END IF;
  IF pg_catalog.to_regclass('public.players') IS NULL THEN v_missing := pg_catalog.array_append(v_missing, 'public.players'); END IF;
  IF pg_catalog.to_regclass('public.franchises') IS NULL THEN v_missing := pg_catalog.array_append(v_missing, 'public.franchises'); END IF;
  IF pg_catalog.to_regprocedure('public.join_draft_room(text,text,text)') IS NULL THEN v_missing := pg_catalog.array_append(v_missing, 'RPC public.join_draft_room(text,text,text)'); END IF;
  IF pg_catalog.to_regprocedure('public.resolve_draft_toss(text)') IS NULL THEN v_missing := pg_catalog.array_append(v_missing, 'RPC public.resolve_draft_toss(text)'); END IF;
  IF pg_catalog.to_regprocedure('public.select_draft_player(uuid)') IS NULL THEN v_missing := pg_catalog.array_append(v_missing, 'RPC public.select_draft_player(uuid)'); END IF;
  IF pg_catalog.to_regprocedure('public.undo_latest_draft_pick()') IS NULL THEN v_missing := pg_catalog.array_append(v_missing, 'RPC public.undo_latest_draft_pick()'); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated') THEN v_missing := pg_catalog.array_append(v_missing, 'role authenticated'); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon') THEN v_missing := pg_catalog.array_append(v_missing, 'role anon'); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role') THEN v_missing := pg_catalog.array_append(v_missing, 'role service_role'); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_publication WHERE pubname = 'supabase_realtime') THEN v_missing := pg_catalog.array_append(v_missing, 'publication supabase_realtime'); END IF;

  IF pg_catalog.cardinality(v_missing) > 0 THEN
    RAISE EXCEPTION 'Room migration preflight failed; missing expected objects: %', pg_catalog.array_to_string(v_missing, ', ');
  END IF;
  IF pg_catalog.pg_get_function_result('public.join_draft_room(text,text,text)'::regprocedure) <> 'uuid' THEN
    RAISE EXCEPTION 'Room migration preflight failed; join_draft_room(text,text,text) must return uuid';
  END IF;
  SELECT pg_catalog.string_agg(expected.table_name || '.' || expected.column_name, ', ')
  INTO v_result
  FROM (VALUES
    ('rooms','id'),('rooms','room_code'),('rooms','mode'),('rooms','status'),('rooms','phase'),('rooms','host_user_id'),('rooms','current_turn_user_id'),('rooms','updated_at'),
    ('room_members','room_id'),('room_members','user_id'),('room_members','seat'),('room_members','display_name'),('room_members','franchise_id'),
    ('team_selections','id'),('team_selections','room_id'),('team_selections','user_id'),('team_selections','player_id'),('team_selections','selection_type'),('team_selections','pick_number'),('team_selections','pick_order'),
    ('player_franchises','player_id'),('player_franchises','franchise_id'),('players','id'),('franchises','id')
  ) AS expected(table_name, column_name)
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute AS a
    WHERE a.attrelid = pg_catalog.to_regclass('public.' || expected.table_name)
      AND a.attname = expected.column_name AND a.attnum > 0 AND NOT a.attisdropped
  );
  IF v_result IS NOT NULL THEN
    RAISE EXCEPTION 'Room migration preflight failed; required live columns are missing: %', v_result;
  END IF;
  IF EXISTS (
       SELECT 1 FROM pg_catalog.pg_constraint
       WHERE conname = 'team_selections_batting_position_check'
         AND conrelid = 'public.team_selections'::regclass
     )
     OR EXISTS (
       SELECT 1 FROM pg_catalog.pg_attribute
       WHERE attrelid = 'public.team_selections'::regclass
         AND attname IN ('batting_position', 'batting_order_before', 'batting_order_after')
         AND attnum > 0 AND NOT attisdropped
     ) THEN
    RAISE EXCEPTION 'Room migration preflight failed; batting-order objects already exist. Inspect possible partial or manual application before retrying.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.team_selections
    GROUP BY room_id, user_id, selection_type
    HAVING count(*) FILTER (WHERE selection_type = 'regular') > 11
       OR count(*) FILTER (WHERE selection_type = 'impact') > 1
  ) THEN
    RAISE EXCEPTION 'Room migration preflight failed; existing selection counts exceed the supported XI/Impact limits';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.rooms AS r
    WHERE r.status = 'drafting'
      AND (SELECT count(*) FROM public.team_selections AS s WHERE s.room_id = r.id AND s.selection_type = 'regular') = 22
      AND (SELECT count(*) FROM public.team_selections AS s WHERE s.room_id = r.id AND s.selection_type = 'impact') = 2
      AND (
        (SELECT count(*) FROM public.room_members AS rm WHERE rm.room_id = r.id) <> 2
        OR EXISTS (
          SELECT 1 FROM public.room_members AS rm
          WHERE rm.room_id = r.id
            AND ((SELECT count(*) FROM public.team_selections AS s WHERE s.room_id = r.id AND s.user_id = rm.user_id AND s.selection_type = 'regular') <> 11
              OR (SELECT count(*) FROM public.team_selections AS s WHERE s.room_id = r.id AND s.user_id = rm.user_id AND s.selection_type = 'impact') <> 1)
        )
      )
  ) THEN
    RAISE EXCEPTION 'Room migration preflight failed; a full drafting room has invalid member/pick distribution. Repair it before migration.';
  END IF;
END;
$preflight$;

ALTER TABLE public.team_selections
  ADD COLUMN batting_position smallint;
ALTER TABLE public.team_selections
  ADD COLUMN batting_order_before jsonb;
ALTER TABLE public.team_selections
  ADD COLUMN batting_order_after jsonb;

-- Preserve an existing draft's pick-order as its initial batting order.
-- Positions are unique per room/user and the source order is deterministic.
WITH ranked_regular_selections AS (
  SELECT s.id,
    pg_catalog.row_number() OVER (
      PARTITION BY s.room_id, s.user_id
      ORDER BY s.pick_number, s.pick_order, s.id
    )::smallint AS batting_position
  FROM public.team_selections AS s
  WHERE s.selection_type = 'regular'
)
UPDATE public.team_selections AS s
SET batting_position = ranked.batting_position
FROM ranked_regular_selections AS ranked
WHERE ranked.id = s.id;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conname = 'team_selections_batting_position_check'
      AND conrelid = 'public.team_selections'::regclass
  ) THEN
    ALTER TABLE public.team_selections
      ADD CONSTRAINT team_selections_batting_position_check
      CHECK (batting_position IS NULL OR batting_position BETWEEN 1 AND 11);
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS team_selections_unique_regular_batting_pos
  ON public.team_selections (room_id, user_id, batting_position)
  WHERE selection_type = 'regular' AND batting_position IS NOT NULL;

CREATE INDEX IF NOT EXISTS team_selections_room_user_pos_idx
  ON public.team_selections (room_id, user_id, selection_type, batting_position);

-- Older clients could leave a fully picked room in drafting. Close only rooms
-- with both complete XIs and one impact pick per member; the preflight rejects
-- malformed full rooms so this repair cannot silently bless partial data.
UPDATE public.rooms AS r
SET status = 'completed', phase = 'completed', current_turn_user_id = NULL, updated_at = now()
WHERE r.status = 'drafting'
  AND (SELECT count(*) FROM public.room_members AS rm WHERE rm.room_id = r.id) = 2
  AND (SELECT count(*) FROM public.team_selections AS s WHERE s.room_id = r.id AND s.selection_type = 'regular') = 22
  AND (SELECT count(*) FROM public.team_selections AS s WHERE s.room_id = r.id AND s.selection_type = 'impact') = 2
  AND NOT EXISTS (
    SELECT 1 FROM public.room_members AS rm
    WHERE rm.room_id = r.id
      AND ((SELECT count(*) FROM public.team_selections AS s WHERE s.room_id = r.id AND s.user_id = rm.user_id AND s.selection_type = 'regular') <> 11
        OR (SELECT count(*) FROM public.team_selections AS s WHERE s.room_id = r.id AND s.user_id = rm.user_id AND s.selection_type = 'impact') <> 1)
  );

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'team_selections'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.team_selections;
  END IF;
END;
$$;

-- Called only by the room-locked public RPCs below. Positions remain distinct
-- from the draft's pick_number and pick_order values.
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
SET search_path = ''
AS $$
DECLARE
  v_old_pos smallint;
  v_occupant_id uuid;
  v_block_end smallint;
  v_cursor integer;
BEGIN
  IF p_target_pos IS NULL OR p_target_pos < 1 OR p_target_pos > 11 THEN
    RAISE EXCEPTION 'Batting position must be between 1 and 11';
  END IF;
  IF p_strategy NOT IN ('shift', 'swap') THEN
    RAISE EXCEPTION 'Invalid placement strategy. Use shift or swap';
  END IF;

  PERFORM 1
  FROM public.team_selections AS s
  WHERE s.room_id = p_room_id
    AND s.user_id = p_user_id
    AND s.selection_type = 'regular'
  FOR UPDATE;

  SELECT s.batting_position INTO v_old_pos
  FROM public.team_selections AS s
  WHERE s.id = p_selection_id
    AND s.room_id = p_room_id
    AND s.user_id = p_user_id
    AND s.selection_type = 'regular';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player selection not found in your regular XI';
  END IF;
  IF v_old_pos = p_target_pos THEN
    RETURN;
  END IF;

  SELECT s.id INTO v_occupant_id
  FROM public.team_selections AS s
  WHERE s.room_id = p_room_id
    AND s.user_id = p_user_id
    AND s.selection_type = 'regular'
    AND s.batting_position = p_target_pos
    AND s.id <> p_selection_id;

  IF v_occupant_id IS NULL THEN
    UPDATE public.team_selections SET batting_position = p_target_pos
    WHERE id = p_selection_id;
    RETURN;
  END IF;

  IF p_strategy = 'swap' THEN
    UPDATE public.team_selections SET batting_position = NULL WHERE id = v_occupant_id;
    UPDATE public.team_selections SET batting_position = p_target_pos WHERE id = p_selection_id;

    IF v_old_pos IS NULL THEN
      SELECT gs INTO v_cursor
      FROM pg_catalog.generate_series(1, 11) AS gs
      WHERE NOT EXISTS (
        SELECT 1
        FROM public.team_selections AS s
        WHERE s.room_id = p_room_id
          AND s.user_id = p_user_id
          AND s.selection_type = 'regular'
          AND s.batting_position = gs
      )
      ORDER BY gs
      LIMIT 1;
      IF v_cursor IS NULL THEN
        RAISE EXCEPTION 'No free regular batting position is available for the displaced player';
      END IF;
      UPDATE public.team_selections SET batting_position = v_cursor WHERE id = v_occupant_id;
    ELSE
      UPDATE public.team_selections SET batting_position = v_old_pos WHERE id = v_occupant_id;
    END IF;
    RETURN;
  END IF;

  IF v_old_pos IS NULL THEN
    v_block_end := p_target_pos;
    WHILE v_block_end < 11 AND EXISTS (
      SELECT 1
      FROM public.team_selections AS s
      WHERE s.room_id = p_room_id
        AND s.user_id = p_user_id
        AND s.selection_type = 'regular'
        AND s.batting_position = v_block_end + 1
        AND s.id <> p_selection_id
    ) LOOP
      v_block_end := v_block_end + 1;
    END LOOP;
    IF v_block_end = 11 THEN
      RAISE EXCEPTION 'Cannot shift into No. % because position 11 is occupied. Choose an empty position or use Swap.', p_target_pos;
    END IF;
    FOR v_cursor IN REVERSE v_block_end..p_target_pos LOOP
      UPDATE public.team_selections
      SET batting_position = v_cursor + 1
      WHERE room_id = p_room_id
        AND user_id = p_user_id
        AND selection_type = 'regular'
        AND batting_position = v_cursor
        AND id <> p_selection_id;
    END LOOP;
    UPDATE public.team_selections SET batting_position = p_target_pos WHERE id = p_selection_id;
    RETURN;
  END IF;

  UPDATE public.team_selections SET batting_position = NULL WHERE id = p_selection_id;
  IF p_target_pos < v_old_pos THEN
    FOR v_cursor IN REVERSE (v_old_pos - 1)..p_target_pos LOOP
      UPDATE public.team_selections
      SET batting_position = v_cursor + 1
      WHERE room_id = p_room_id
        AND user_id = p_user_id
        AND selection_type = 'regular'
        AND batting_position = v_cursor;
    END LOOP;
  ELSE
    FOR v_cursor IN (v_old_pos + 1)..p_target_pos LOOP
      UPDATE public.team_selections
      SET batting_position = v_cursor - 1
      WHERE room_id = p_room_id
        AND user_id = p_user_id
        AND selection_type = 'regular'
        AND batting_position = v_cursor;
    END LOOP;
  END IF;
  UPDATE public.team_selections SET batting_position = p_target_pos WHERE id = p_selection_id;
END;
$$;

REVOKE ALL PRIVILEGES ON FUNCTION public._apply_regular_batting_position(uuid, uuid, uuid, smallint, text)
  FROM PUBLIC, anon, authenticated, service_role;

-- Join atomically while holding the room lock and enforce different franchises.
CREATE OR REPLACE FUNCTION public.join_draft_room(
  p_room_code text,
  p_display_name text,
  p_franchise_id text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_room public.rooms%ROWTYPE;
  v_member_count integer;
  v_host_franchise text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;
  IF nullif(trim(p_display_name), '') IS NULL THEN RAISE EXCEPTION 'Enter a display name'; END IF;

  SELECT r.* INTO v_room
  FROM public.rooms AS r
  WHERE r.room_code = upper(trim(p_room_code))
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Room code not found'; END IF;
  IF v_room.status <> 'waiting' THEN RAISE EXCEPTION 'This room is no longer waiting for a player'; END IF;

  SELECT count(*) INTO v_member_count
  FROM public.room_members AS rm WHERE rm.room_id = v_room.id;
  IF v_member_count <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.room_members AS rm
    WHERE rm.room_id = v_room.id AND rm.seat = 1 AND rm.user_id = v_room.host_user_id
  ) THEN
    RAISE EXCEPTION 'This room is not in a valid one-player waiting state';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.room_members AS rm
    WHERE rm.room_id = v_room.id AND rm.user_id = v_user
  ) THEN
    RAISE EXCEPTION 'You are already in this room';
  END IF;

  IF v_room.mode = 'team_vs_team' THEN
    IF p_franchise_id IS NULL THEN RAISE EXCEPTION 'Choose your franchise'; END IF;
    SELECT rm.franchise_id INTO v_host_franchise
    FROM public.room_members AS rm
    WHERE rm.room_id = v_room.id AND rm.seat = 1 AND rm.user_id = v_room.host_user_id;
    IF v_host_franchise IS NULL THEN RAISE EXCEPTION 'The host franchise is missing'; END IF;
    IF p_franchise_id = v_host_franchise THEN
      RAISE EXCEPTION 'Choose a different franchise from the host';
    END IF;
  ELSIF v_room.mode = 'all_teams' THEN
    IF p_franchise_id IS NOT NULL THEN RAISE EXCEPTION 'Franchise is not used in All Teams mode'; END IF;
  ELSE
    RAISE EXCEPTION 'Invalid game mode';
  END IF;

  INSERT INTO public.room_members(room_id, user_id, seat, display_name, franchise_id)
  VALUES (v_room.id, v_user, 2, trim(p_display_name), p_franchise_id);
  UPDATE public.rooms SET status = 'toss', updated_at = now() WHERE id = v_room.id;
  RETURN v_room.id;
END;
$$;

-- Read-only join preflight so Team vs Team clients can reject a duplicate
-- franchise before submitting the join. The join RPC repeats the check under lock.
CREATE OR REPLACE FUNCTION public.get_room_join_preview(p_room_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_mode text;
  v_status text;
  v_host_franchise text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;
  SELECT r.mode, r.status, rm.franchise_id
  INTO v_mode, v_status, v_host_franchise
  FROM public.rooms AS r
  JOIN public.room_members AS rm ON rm.room_id = r.id AND rm.seat = 1 AND rm.user_id = r.host_user_id
  WHERE r.room_code = upper(trim(p_room_code));
  IF NOT FOUND THEN RAISE EXCEPTION 'Room code not found'; END IF;
  IF v_status <> 'waiting' THEN RAISE EXCEPTION 'This room is no longer waiting for a player'; END IF;
  RETURN jsonb_build_object('mode', v_mode, 'host_franchise_id', v_host_franchise);
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_draft_toss_in_room(p_room_id uuid, p_choice text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_room public.rooms%ROWTYPE;
  v_member_count integer;
  v_opponent uuid;
  v_result text;
  v_first uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;
  IF p_choice IS NULL THEN RAISE EXCEPTION 'Choose heads or tails'; END IF;
  IF p_choice NOT IN ('heads', 'tails') THEN RAISE EXCEPTION 'Choose heads or tails'; END IF;
  SELECT r.* INTO v_room FROM public.rooms AS r WHERE r.id = p_room_id FOR UPDATE;
  IF NOT FOUND OR v_room.status <> 'toss' THEN RAISE EXCEPTION 'No room is ready for the toss'; END IF;
  IF v_room.host_user_id <> v_user THEN RAISE EXCEPTION 'Only the room host can call the toss'; END IF;
  SELECT count(*) INTO v_member_count FROM public.room_members AS rm WHERE rm.room_id = p_room_id;
  IF v_member_count <> 2 OR NOT EXISTS (
    SELECT 1 FROM public.room_members AS rm
    WHERE rm.room_id = p_room_id AND rm.user_id = v_user AND rm.seat = 1
  ) THEN RAISE EXCEPTION 'This room is not ready for the toss'; END IF;
  SELECT rm.user_id INTO v_opponent
  FROM public.room_members AS rm
  WHERE rm.room_id = p_room_id AND rm.user_id <> v_user;
  IF v_opponent IS NULL THEN RAISE EXCEPTION 'Opponent is missing from this room'; END IF;
  v_result := CASE WHEN random() < 0.5 THEN 'heads' ELSE 'tails' END;
  v_first := CASE WHEN p_choice = v_result THEN v_user ELSE v_opponent END;
  UPDATE public.rooms
  SET toss_choice = p_choice,
      toss_result = v_result,
      first_picker_user_id = v_first,
      current_turn_user_id = v_first,
      status = 'drafting',
      phase = 'regular',
      updated_at = now()
  WHERE id = p_room_id;
  RETURN jsonb_build_object('result', v_result, 'first_picker_user_id', v_first);
END;
$$;

-- Explicit-room picker. The room row is the serialization lock for pick and undo
-- operations; no active room is inferred from the user's other memberships.
CREATE OR REPLACE FUNCTION public.select_draft_player_with_position_in_room(
  p_room_id uuid,
  p_player_id uuid,
  p_batting_position smallint DEFAULT NULL,
  p_strategy text DEFAULT 'shift'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_room public.rooms%ROWTYPE;
  v_member public.room_members%ROWTYPE;
  v_member_count integer;
  v_opponent uuid;
  v_count integer;
  v_regular_total integer;
  v_impact_total integer;
  v_pick_number integer;
  v_selection_id uuid;
  v_kind text;
  v_strategy text := COALESCE(p_strategy, 'shift');
  v_batting_order_before jsonb;
  v_batting_order_after jsonb;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;

  SELECT r.* INTO v_room
  FROM public.rooms AS r
  WHERE r.id = p_room_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Room not found'; END IF;
  IF v_room.status <> 'drafting' THEN RAISE EXCEPTION 'This draft is not active'; END IF;

  SELECT count(*) INTO v_member_count
  FROM public.room_members AS rm WHERE rm.room_id = p_room_id;
  IF v_member_count <> 2 THEN RAISE EXCEPTION 'Draft room must have exactly two players'; END IF;
  SELECT rm.* INTO v_member
  FROM public.room_members AS rm
  WHERE rm.room_id = p_room_id AND rm.user_id = v_user;
  IF NOT FOUND THEN RAISE EXCEPTION 'You are not a member of this room'; END IF;
  IF v_room.current_turn_user_id IS DISTINCT FROM v_user THEN RAISE EXCEPTION 'It is not your turn'; END IF;
  SELECT rm.user_id INTO v_opponent
  FROM public.room_members AS rm
  WHERE rm.room_id = p_room_id AND rm.user_id <> v_user;
  IF v_opponent IS NULL THEN RAISE EXCEPTION 'Opponent is missing from this room'; END IF;

  IF NOT EXISTS (SELECT 1 FROM public.players AS p WHERE p.id = p_player_id) THEN
    RAISE EXCEPTION 'Player not found';
  END IF;
  IF v_room.mode = 'team_vs_team' AND NOT EXISTS (
    SELECT 1 FROM public.player_franchises AS pf
    WHERE pf.player_id = p_player_id AND pf.franchise_id = v_member.franchise_id
  ) THEN
    RAISE EXCEPTION 'This player has not represented your selected franchise';
  END IF;

  v_kind := v_room.phase;
  IF v_kind NOT IN ('regular', 'impact') THEN RAISE EXCEPTION 'Draft is complete'; END IF;
  IF v_kind = 'regular' THEN
    IF p_batting_position IS NULL OR p_batting_position < 1 OR p_batting_position > 11 THEN
      RAISE EXCEPTION 'Choose a batting position from No. 1 to No. 11';
    END IF;
    IF v_strategy NOT IN ('shift', 'swap') THEN RAISE EXCEPTION 'Invalid placement strategy. Use shift or swap'; END IF;
    SELECT jsonb_build_object(
      'room_id', p_room_id,
      'user_id', v_user,
      'players', COALESCE(
        jsonb_agg(
          jsonb_build_object('player_id', s.player_id, 'batting_position', s.batting_position)
          ORDER BY s.batting_position NULLS LAST, s.pick_order
        ),
        '[]'::jsonb
      )
    )
    INTO v_batting_order_before
    FROM public.team_selections AS s
    WHERE s.room_id = p_room_id
      AND s.user_id = v_user
      AND s.selection_type = 'regular';
  ELSIF p_batting_position IS NOT NULL AND (p_batting_position < 1 OR p_batting_position > 11) THEN
    RAISE EXCEPTION 'Impact Player planned batting position must be between 1 and 11';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.team_selections AS s
  WHERE s.room_id = p_room_id AND s.user_id = v_user AND s.selection_type = v_kind;
  IF v_kind = 'regular' AND v_count >= 11 THEN RAISE EXCEPTION 'Your XI is already complete'; END IF;
  IF v_kind = 'impact' AND v_count >= 1 THEN RAISE EXCEPTION 'You already selected your Impact Player'; END IF;
  v_pick_number := v_count + 1;

  INSERT INTO public.team_selections(
    room_id, user_id, player_id, selection_type, pick_number, batting_order_before
  )
  VALUES (
    p_room_id, v_user, p_player_id, v_kind, v_pick_number,
    CASE WHEN v_kind = 'regular' THEN v_batting_order_before ELSE NULL END
  )
  RETURNING id INTO v_selection_id;

  IF v_kind = 'regular' THEN
    PERFORM public._apply_regular_batting_position(
      p_room_id, v_user, v_selection_id, p_batting_position, v_strategy
    );
    SELECT jsonb_build_object(
      'room_id', p_room_id,
      'user_id', v_user,
      'players', COALESCE(
        jsonb_agg(
          jsonb_build_object('player_id', s.player_id, 'batting_position', s.batting_position)
          ORDER BY s.batting_position NULLS LAST, s.pick_order
        ),
        '[]'::jsonb
      )
    )
    INTO v_batting_order_after
    FROM public.team_selections AS s
    WHERE s.room_id = p_room_id
      AND s.user_id = v_user
      AND s.selection_type = 'regular';
    UPDATE public.team_selections AS s
    SET batting_order_after = v_batting_order_after
    WHERE s.id = v_selection_id;
    SELECT count(*) INTO v_regular_total
    FROM public.team_selections AS s
    WHERE s.room_id = p_room_id AND s.selection_type = 'regular';
    IF v_regular_total = 22 THEN
      UPDATE public.rooms
      SET phase = 'impact',
          current_turn_user_id = (SELECT rm.user_id FROM public.room_members AS rm WHERE rm.room_id = p_room_id AND rm.seat = 1),
          updated_at = now()
      WHERE id = p_room_id;
    ELSE
      UPDATE public.rooms SET current_turn_user_id = v_opponent, updated_at = now() WHERE id = p_room_id;
    END IF;
  ELSE
    UPDATE public.team_selections AS s
    SET batting_position = p_batting_position
    WHERE s.id = v_selection_id;
    SELECT count(*) INTO v_impact_total
    FROM public.team_selections AS s
    WHERE s.room_id = p_room_id AND s.selection_type = 'impact';
    IF v_impact_total = 2 THEN
      UPDATE public.rooms
      SET phase = 'completed', status = 'completed', current_turn_user_id = NULL, updated_at = now()
      WHERE id = p_room_id;
    ELSE
      UPDATE public.rooms SET current_turn_user_id = v_opponent, updated_at = now() WHERE id = p_room_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'selected', true,
    'selection_type', v_kind,
    'pick_number', v_pick_number,
    'selection_id', v_selection_id,
    'room_id', p_room_id,
    'batting_position', p_batting_position,
    'strategy', v_strategy
  );
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'That player has already been selected, or this pick slot is occupied';
END;
$$;

CREATE OR REPLACE FUNCTION public.move_batting_position(
  p_room_id uuid,
  p_player_id uuid,
  p_target_position smallint,
  p_strategy text DEFAULT 'shift'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_status text;
  v_sel public.team_selections%ROWTYPE;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT r.status INTO v_status FROM public.rooms AS r WHERE r.id = p_room_id FOR UPDATE;
  IF v_status IS NULL OR v_status NOT IN ('drafting', 'completed') THEN
    RAISE EXCEPTION 'Batting order can only be changed during or after the draft';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.room_members AS rm WHERE rm.room_id = p_room_id AND rm.user_id = v_user
  ) THEN RAISE EXCEPTION 'You are not a member of this room'; END IF;
  SELECT s.* INTO v_sel FROM public.team_selections AS s
  WHERE s.room_id = p_room_id AND s.user_id = v_user AND s.player_id = p_player_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'You can only rearrange players on your own team'; END IF;
  IF v_sel.selection_type = 'impact' THEN
    IF p_target_position IS NOT NULL AND (p_target_position < 1 OR p_target_position > 11) THEN
      RAISE EXCEPTION 'Impact Player planned batting position must be between 1 and 11';
    END IF;
    UPDATE public.team_selections SET batting_position = p_target_position WHERE id = v_sel.id;
    RETURN jsonb_build_object('updated', true, 'selection_type', 'impact', 'player_id', p_player_id, 'batting_position', p_target_position);
  END IF;
  PERFORM public._apply_regular_batting_position(p_room_id, v_user, v_sel.id, p_target_position, COALESCE(p_strategy, 'shift'));
  RETURN jsonb_build_object('updated', true, 'selection_type', 'regular', 'player_id', p_player_id, 'batting_position', p_target_position, 'strategy', COALESCE(p_strategy, 'shift'));
END;
$$;

CREATE OR REPLACE FUNCTION public.swap_batting_positions(
  p_room_id uuid,
  p_player_a_id uuid,
  p_player_b_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_status text;
  v_a public.team_selections%ROWTYPE;
  v_b public.team_selections%ROWTYPE;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_player_a_id = p_player_b_id THEN RAISE EXCEPTION 'Select two different players to swap'; END IF;
  SELECT r.status INTO v_status FROM public.rooms AS r WHERE r.id = p_room_id FOR UPDATE;
  IF v_status IS NULL OR v_status NOT IN ('drafting', 'completed') THEN
    RAISE EXCEPTION 'Batting order can only be changed during or after the draft';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.room_members AS rm WHERE rm.room_id = p_room_id AND rm.user_id = v_user
  ) THEN RAISE EXCEPTION 'You are not a member of this room'; END IF;
  PERFORM 1 FROM public.team_selections AS s
  WHERE s.room_id = p_room_id AND s.user_id = v_user AND s.selection_type = 'regular'
  FOR UPDATE;
  SELECT s.* INTO v_a FROM public.team_selections AS s
  WHERE s.room_id = p_room_id AND s.user_id = v_user AND s.player_id = p_player_a_id AND s.selection_type = 'regular';
  SELECT s.* INTO v_b FROM public.team_selections AS s
  WHERE s.room_id = p_room_id AND s.user_id = v_user AND s.player_id = p_player_b_id AND s.selection_type = 'regular';
  IF v_a.id IS NULL OR v_b.id IS NULL THEN RAISE EXCEPTION 'Both players must be in your regular XI to swap positions'; END IF;
  UPDATE public.team_selections SET batting_position = NULL WHERE id = v_a.id;
  UPDATE public.team_selections SET batting_position = v_a.batting_position WHERE id = v_b.id;
  UPDATE public.team_selections SET batting_position = v_b.batting_position WHERE id = v_a.id;
  RETURN jsonb_build_object('swapped', true, 'player_a_id', p_player_a_id, 'player_a_pos', v_b.batting_position, 'player_b_id', p_player_b_id, 'player_b_pos', v_a.batting_position);
END;
$$;

CREATE OR REPLACE FUNCTION public.set_impact_batting_position(
  p_room_id uuid,
  p_batting_position smallint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_status text;
  v_selection_id uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_batting_position IS NOT NULL AND (p_batting_position < 1 OR p_batting_position > 11) THEN
    RAISE EXCEPTION 'Impact Player batting position must be between 1 and 11';
  END IF;
  SELECT r.status INTO v_status FROM public.rooms AS r WHERE r.id = p_room_id FOR UPDATE;
  IF v_status IS NULL OR v_status NOT IN ('drafting', 'completed') THEN
    RAISE EXCEPTION 'Batting order can only be changed during or after the draft';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.room_members AS rm WHERE rm.room_id = p_room_id AND rm.user_id = v_user
  ) THEN RAISE EXCEPTION 'You are not a member of this room'; END IF;
  UPDATE public.team_selections AS s
  SET batting_position = p_batting_position
  WHERE s.room_id = p_room_id AND s.user_id = v_user AND s.selection_type = 'impact'
  RETURNING s.id INTO v_selection_id;
  IF v_selection_id IS NULL THEN RAISE EXCEPTION 'You have not selected an Impact Player yet'; END IF;
  RETURN jsonb_build_object('updated', true, 'selection_type', 'impact', 'batting_position', p_batting_position);
END;
$$;

CREATE OR REPLACE FUNCTION public.reorder_batting_order(p_room_id uuid, p_order jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_status text;
  v_expected integer;
  v_given integer;
  v_item jsonb;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT r.status INTO v_status FROM public.rooms AS r WHERE r.id = p_room_id FOR UPDATE;
  IF v_status IS NULL OR v_status NOT IN ('drafting', 'completed') THEN
    RAISE EXCEPTION 'Batting order can only be changed during or after the draft';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.room_members AS rm WHERE rm.room_id = p_room_id AND rm.user_id = v_user
  ) THEN RAISE EXCEPTION 'You are not a member of this room'; END IF;
  IF p_order IS NULL OR jsonb_typeof(p_order) <> 'array' THEN RAISE EXCEPTION 'Order payload must be a JSON array'; END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_order) AS e
    WHERE jsonb_typeof(e) IS DISTINCT FROM 'object'
      OR NOT (e ? 'player_id')
      OR e->'player_id' = 'null'::jsonb
  ) THEN
    RAISE EXCEPTION 'Every batting-order entry must include player_id';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_order) AS e
    WHERE jsonb_typeof(e->'player_id') IS DISTINCT FROM 'string'
      OR COALESCE(e->>'player_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', true)
  ) THEN
    RAISE EXCEPTION 'Every player_id must be a valid UUID';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_order) AS e
    WHERE NOT (e ? 'batting_position')
      OR e->'batting_position' = 'null'::jsonb
  ) THEN
    RAISE EXCEPTION 'Every batting-order entry must include batting_position';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_order) AS e
    WHERE jsonb_typeof(e->'batting_position') IS DISTINCT FROM 'number'
      OR COALESCE(e->>'batting_position' !~ '^-?[0-9]+$', true)
  ) THEN
    RAISE EXCEPTION 'Every batting_position must be an integer';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_order) AS e
    WHERE e->>'batting_position' NOT IN ('1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11')
  ) THEN
    RAISE EXCEPTION 'Every batting_position must be between 1 and 11';
  END IF;
  SELECT count(*) INTO v_given FROM jsonb_array_elements(p_order);
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_order) AS e
    GROUP BY (e->>'player_id')::uuid
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate player_id values are not allowed';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_order) AS e
    GROUP BY (e->>'batting_position')::smallint
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate batting_position values are not allowed';
  END IF;

  PERFORM 1 FROM public.team_selections AS s
  WHERE s.room_id = p_room_id AND s.user_id = v_user AND s.selection_type = 'regular'
  FOR UPDATE;
  SELECT count(*) INTO v_expected FROM public.team_selections AS s
  WHERE s.room_id = p_room_id AND s.user_id = v_user AND s.selection_type = 'regular';
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_order) AS e
    WHERE NOT EXISTS (
      SELECT 1 FROM public.team_selections AS s
      WHERE s.room_id = p_room_id AND s.user_id = v_user AND s.selection_type = 'regular'
        AND s.player_id = (e->>'player_id')::uuid
    )
  ) THEN
    RAISE EXCEPTION 'Every player_id must belong to your regular XI';
  END IF;
  IF v_given <> v_expected THEN
    RAISE EXCEPTION 'Order must include every player in your regular XI exactly once';
  END IF;

  UPDATE public.team_selections AS s SET batting_position = NULL
  WHERE s.room_id = p_room_id AND s.user_id = v_user AND s.selection_type = 'regular';
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_order) LOOP
    UPDATE public.team_selections AS s
    SET batting_position = (v_item->>'batting_position')::smallint
    WHERE s.room_id = p_room_id AND s.user_id = v_user AND s.selection_type = 'regular'
      AND s.player_id = (v_item->>'player_id')::uuid;
    IF NOT FOUND THEN RAISE EXCEPTION 'Player % does not belong to your regular XI', v_item->>'player_id'; END IF;
  END LOOP;
  RETURN jsonb_build_object('reordered', true, 'count', v_given);
END;
$$;

-- Undo is room-explicit and uses the same room-first lock as pick operations.
CREATE OR REPLACE FUNCTION public.undo_latest_draft_pick_in_room(p_room_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_room public.rooms%ROWTYPE;
  v_member_count integer;
  v_last public.team_selections%ROWTYPE;
  v_snapshot jsonb;
  v_snapshot_after jsonb;
  v_current_order jsonb;
  v_snapshot_count integer;
  v_snapshot_unique_players integer;
  v_snapshot_unique_positions integer;
  v_regular_count integer;
  v_impact_count integer;
  v_batting_order_restored boolean := false;
  v_item jsonb;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;
  SELECT r.* INTO v_room FROM public.rooms AS r WHERE r.id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No active draft found'; END IF;
  IF v_room.status <> 'drafting' THEN RAISE EXCEPTION 'Undo is allowed only while the draft is active'; END IF;
  SELECT count(*) INTO v_member_count FROM public.room_members AS rm WHERE rm.room_id = p_room_id;
  IF v_member_count <> 2 OR NOT EXISTS (
    SELECT 1 FROM public.room_members AS rm WHERE rm.room_id = p_room_id AND rm.user_id = v_user
  ) THEN RAISE EXCEPTION 'You are not in a valid active draft room'; END IF;
  SELECT s.* INTO v_last FROM public.team_selections AS s
  WHERE s.room_id = p_room_id ORDER BY s.pick_order DESC LIMIT 1;
  IF NOT FOUND OR v_last.user_id <> v_user THEN
    RAISE EXCEPTION 'You can undo only your latest pick, before your opponent picks';
  END IF;

  SELECT count(*) INTO v_regular_count
  FROM public.team_selections AS s
  WHERE s.room_id = p_room_id AND s.selection_type = 'regular';
  SELECT count(*) INTO v_impact_count
  FROM public.team_selections AS s
  WHERE s.room_id = p_room_id AND s.selection_type = 'impact';
  IF v_room.phase = 'regular' THEN
    IF v_last.selection_type <> 'regular'
       OR v_regular_count < 1 OR v_regular_count > 21
       OR v_impact_count <> 0
       OR NOT EXISTS (
         SELECT 1 FROM public.room_members AS rm
         WHERE rm.room_id = p_room_id
           AND rm.user_id = v_room.current_turn_user_id
           AND rm.user_id <> v_user
       ) THEN
      RAISE EXCEPTION 'Undo is not available in the current regular-draft turn state';
    END IF;
  ELSIF v_room.phase = 'impact' AND v_last.selection_type = 'regular' THEN
    IF v_regular_count <> 22 OR v_impact_count <> 0
       OR NOT EXISTS (
         SELECT 1 FROM public.room_members AS rm
         WHERE rm.room_id = p_room_id AND rm.seat = 1
           AND rm.user_id = v_room.current_turn_user_id
       ) THEN
      RAISE EXCEPTION 'Undo is not available in the 22nd-pick transition state';
    END IF;
  ELSIF v_room.phase = 'impact' AND v_last.selection_type = 'impact' THEN
    IF v_regular_count <> 22 OR v_impact_count <> 1
       OR NOT EXISTS (
         SELECT 1 FROM public.room_members AS rm
         WHERE rm.room_id = p_room_id
           AND rm.user_id = v_room.current_turn_user_id
           AND rm.user_id <> v_user
       ) THEN
      RAISE EXCEPTION 'Undo is not available in the current Impact Player turn state';
    END IF;
  ELSE
    RAISE EXCEPTION 'Undo is not available in the current draft phase';
  END IF;

  v_snapshot := v_last.batting_order_before;
  v_snapshot_after := v_last.batting_order_after;
  IF v_last.selection_type = 'regular' AND v_snapshot IS NOT NULL THEN
    IF pg_catalog.jsonb_typeof(v_snapshot) IS DISTINCT FROM 'object'
       OR v_snapshot->>'room_id' IS DISTINCT FROM p_room_id::text
       OR v_snapshot->>'user_id' IS DISTINCT FROM v_user::text
       OR pg_catalog.jsonb_typeof(v_snapshot->'players') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Batting-order snapshot is invalid or belongs to another room or user';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM pg_catalog.jsonb_array_elements(v_snapshot->'players') AS e(value)
      WHERE pg_catalog.jsonb_typeof(e.value) IS DISTINCT FROM 'object'
         OR pg_catalog.jsonb_typeof(e.value->'player_id') IS DISTINCT FROM 'string'
         OR COALESCE(e.value->>'player_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false) = false
         OR NOT (e.value ? 'batting_position')
         OR (
           e.value->'batting_position' <> 'null'::jsonb
           AND (
             pg_catalog.jsonb_typeof(e.value->'batting_position') IS DISTINCT FROM 'number'
             OR COALESCE(e.value->>'batting_position' !~ '^(1|2|3|4|5|6|7|8|9|10|11)$', true)
           )
         )
    ) THEN
      RAISE EXCEPTION 'Batting-order snapshot contains an invalid player or position';
    END IF;

    SELECT count(*), count(DISTINCT e.value->>'player_id'),
      count(DISTINCT CASE
        WHEN e.value->'batting_position' = 'null'::jsonb THEN NULL
        ELSE e.value->>'batting_position'
      END)
    INTO v_snapshot_count, v_snapshot_unique_players, v_snapshot_unique_positions
    FROM pg_catalog.jsonb_array_elements(v_snapshot->'players') AS e(value);
    IF v_snapshot_count <> v_snapshot_unique_players THEN
      RAISE EXCEPTION 'Batting-order snapshot contains duplicate players';
    END IF;
    IF v_snapshot_unique_positions <> (
      SELECT count(*) FROM pg_catalog.jsonb_array_elements(v_snapshot->'players') AS e(value)
      WHERE e.value->'batting_position' <> 'null'::jsonb
    ) THEN
      RAISE EXCEPTION 'Batting-order snapshot contains duplicate positions';
    END IF;

    IF pg_catalog.jsonb_typeof(v_snapshot_after) IS DISTINCT FROM 'object'
       OR v_snapshot_after->>'room_id' IS DISTINCT FROM p_room_id::text
       OR v_snapshot_after->>'user_id' IS DISTINCT FROM v_user::text
       OR pg_catalog.jsonb_typeof(v_snapshot_after->'players') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Post-pick batting-order snapshot is invalid or belongs to another room or user';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM pg_catalog.jsonb_array_elements(v_snapshot_after->'players') AS e(value)
      WHERE pg_catalog.jsonb_typeof(e.value) IS DISTINCT FROM 'object'
         OR pg_catalog.jsonb_typeof(e.value->'player_id') IS DISTINCT FROM 'string'
         OR COALESCE(e.value->>'player_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false) = false
         OR NOT (e.value ? 'batting_position')
         OR (
           e.value->'batting_position' <> 'null'::jsonb
           AND (
             pg_catalog.jsonb_typeof(e.value->'batting_position') IS DISTINCT FROM 'number'
             OR COALESCE(e.value->>'batting_position' !~ '^(1|2|3|4|5|6|7|8|9|10|11)$', true)
           )
         )
    ) THEN
      RAISE EXCEPTION 'Post-pick batting-order snapshot contains an invalid player or position';
    END IF;
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object('player_id', s.player_id, 'batting_position', s.batting_position)
        ORDER BY s.batting_position NULLS LAST, s.pick_order
      ),
      '[]'::jsonb
    )
    INTO v_current_order
    FROM public.team_selections AS s
    WHERE s.room_id = p_room_id AND s.user_id = v_user AND s.selection_type = 'regular';
    IF v_snapshot_after->'players' IS DISTINCT FROM v_current_order THEN
      RAISE EXCEPTION 'Your batting order changed after this pick; undo was stopped to preserve your manual edits';
    END IF;
  END IF;

  DELETE FROM public.team_selections AS s WHERE s.id = v_last.id;

  IF v_last.selection_type = 'regular' AND v_snapshot IS NOT NULL THEN
    SELECT count(*) INTO v_regular_count
    FROM public.team_selections AS s
    WHERE s.room_id = p_room_id AND s.user_id = v_user AND s.selection_type = 'regular';
    IF v_regular_count <> v_snapshot_count THEN
      RAISE EXCEPTION 'Batting-order snapshot does not match the remaining regular XI';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM pg_catalog.jsonb_array_elements(v_snapshot->'players') AS e(value)
      WHERE NOT EXISTS (
        SELECT 1 FROM public.team_selections AS s
        WHERE s.room_id = p_room_id AND s.user_id = v_user
          AND s.selection_type = 'regular' AND s.player_id = (e.value->>'player_id')::uuid
      )
    ) OR EXISTS (
      SELECT 1 FROM public.team_selections AS s
      WHERE s.room_id = p_room_id AND s.user_id = v_user AND s.selection_type = 'regular'
        AND NOT EXISTS (
          SELECT 1 FROM pg_catalog.jsonb_array_elements(v_snapshot->'players') AS e(value)
          WHERE (e.value->>'player_id')::uuid = s.player_id
        )
    ) THEN
      RAISE EXCEPTION 'Batting-order snapshot contains players outside the remaining regular XI';
    END IF;

    UPDATE public.team_selections AS s
    SET batting_position = NULL
    WHERE s.room_id = p_room_id AND s.user_id = v_user AND s.selection_type = 'regular';
    FOR v_item IN SELECT e.value FROM pg_catalog.jsonb_array_elements(v_snapshot->'players') AS e(value) LOOP
      UPDATE public.team_selections AS s
      SET batting_position = CASE
        WHEN v_item->'batting_position' = 'null'::jsonb THEN NULL
        ELSE (v_item->>'batting_position')::smallint
      END
      WHERE s.room_id = p_room_id AND s.user_id = v_user
        AND s.selection_type = 'regular' AND s.player_id = (v_item->>'player_id')::uuid;
      IF NOT FOUND THEN RAISE EXCEPTION 'A batting-order snapshot player could not be restored'; END IF;
    END LOOP;

    IF EXISTS (
      SELECT player_id, batting_position
      FROM pg_catalog.jsonb_to_recordset(v_snapshot->'players') AS x(player_id uuid, batting_position smallint)
      EXCEPT
      SELECT s.player_id, s.batting_position FROM public.team_selections AS s
      WHERE s.room_id = p_room_id AND s.user_id = v_user AND s.selection_type = 'regular'
    ) OR EXISTS (
      SELECT s.player_id, s.batting_position FROM public.team_selections AS s
      WHERE s.room_id = p_room_id AND s.user_id = v_user AND s.selection_type = 'regular'
      EXCEPT
      SELECT player_id, batting_position
      FROM pg_catalog.jsonb_to_recordset(v_snapshot->'players') AS x(player_id uuid, batting_position smallint)
    ) THEN
      RAISE EXCEPTION 'Restored batting order does not match its snapshot';
    END IF;
    v_batting_order_restored := true;
  END IF;

  SELECT count(*) INTO v_regular_count FROM public.team_selections AS s
  WHERE s.room_id = p_room_id AND s.selection_type = 'regular';
  SELECT count(*) INTO v_impact_count FROM public.team_selections AS s
  WHERE s.room_id = p_room_id AND s.selection_type = 'impact';
  UPDATE public.rooms
  SET status = 'drafting',
      phase = CASE WHEN v_regular_count < 22 THEN 'regular' ELSE 'impact' END,
      current_turn_user_id = v_user,
      updated_at = now()
  WHERE id = p_room_id;
  RETURN jsonb_build_object(
    'undone', true,
    'selection_type', v_last.selection_type,
    'batting_order_restored', v_batting_order_restored,
    'regular_picks_remaining', 22 - v_regular_count,
    'impact_picks_made', v_impact_count
  );
END;
$$;

-- Remove authenticated access to the ambiguous legacy picker and completed-room
-- undo path so clients cannot bypass the explicit-room functions.
REVOKE ALL PRIVILEGES ON FUNCTION public.select_draft_player(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.resolve_draft_toss(text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.undo_latest_draft_pick()
  FROM PUBLIC, anon, authenticated, service_role;
DO $$
BEGIN
  IF pg_catalog.to_regprocedure('public.select_draft_player_with_position(uuid,smallint,text)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL PRIVILEGES ON FUNCTION public.select_draft_player_with_position(uuid, smallint, text) FROM PUBLIC, anon, authenticated, service_role';
  END IF;
END;
$$;
REVOKE ALL PRIVILEGES ON FUNCTION public.get_room_join_preview(text) FROM PUBLIC, anon, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.join_draft_room(text, text, text) FROM PUBLIC, anon, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.resolve_draft_toss_in_room(uuid, text) FROM PUBLIC, anon, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.select_draft_player_with_position_in_room(uuid, uuid, smallint, text) FROM PUBLIC, anon, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.move_batting_position(uuid, uuid, smallint, text) FROM PUBLIC, anon, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.swap_batting_positions(uuid, uuid, uuid) FROM PUBLIC, anon, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.set_impact_batting_position(uuid, smallint) FROM PUBLIC, anon, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.reorder_batting_order(uuid, jsonb) FROM PUBLIC, anon, service_role;
REVOKE ALL PRIVILEGES ON FUNCTION public.undo_latest_draft_pick_in_room(uuid) FROM PUBLIC, anon, service_role;

-- CREATE OR REPLACE preserves prior ACLs. Remove any unexpected direct grants
-- from custom roles too, while retaining each owner and authenticated access.
DO $$
DECLARE
  v_function record;
  v_grant record;
BEGIN
  FOR v_function IN
    SELECT p.oid, p.proowner, p.proacl, p.oid::regprocedure AS signature
    FROM pg_catalog.pg_proc AS p
    WHERE p.oid IN (
      'public.get_room_join_preview(text)'::regprocedure,
      'public.join_draft_room(text,text,text)'::regprocedure,
      'public.resolve_draft_toss_in_room(uuid,text)'::regprocedure,
      'public.select_draft_player_with_position_in_room(uuid,uuid,smallint,text)'::regprocedure,
      'public.move_batting_position(uuid,uuid,smallint,text)'::regprocedure,
      'public.swap_batting_positions(uuid,uuid,uuid)'::regprocedure,
      'public.set_impact_batting_position(uuid,smallint)'::regprocedure,
      'public.reorder_batting_order(uuid,jsonb)'::regprocedure,
      'public.undo_latest_draft_pick_in_room(uuid)'::regprocedure
    )
  LOOP
    FOR v_grant IN
      SELECT DISTINCT x.grantee,
        CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(x.grantee) END AS role_name
      FROM pg_catalog.aclexplode(COALESCE(v_function.proacl, pg_catalog.acldefault('f', v_function.proowner))) AS x
      WHERE x.privilege_type = 'EXECUTE'
    LOOP
      IF v_grant.grantee <> 0
         AND v_grant.role_name <> 'authenticated'
         AND v_grant.role_name <> pg_catalog.pg_get_userbyid(v_function.proowner) THEN
        EXECUTE pg_catalog.format(
          'REVOKE ALL PRIVILEGES ON FUNCTION %s FROM %I',
          v_function.signature,
          v_grant.role_name
        );
      END IF;
    END LOOP;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_room_join_preview(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_draft_room(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_draft_toss_in_room(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.select_draft_player_with_position_in_room(uuid, uuid, smallint, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.move_batting_position(uuid, uuid, smallint, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.swap_batting_positions(uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_impact_batting_position(uuid, smallint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reorder_batting_order(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.undo_latest_draft_pick_in_room(uuid) TO authenticated;

COMMIT;
