-- Runs only after live-schema-baseline.sql, the migration, and fixtures.sql
-- against the disposable PostgreSQL service declared in the workflow.
BEGIN;
SET LOCAL ROLE authenticated;

DO $integration$
DECLARE
  v_signature text;
  v_room uuid := '20000000-0000-4000-8000-000000000001';
  v_second_room uuid := '20000000-0000-4000-8000-000000000002';
  v_team_room uuid := '20000000-0000-4000-8000-000000000003';
  v_join_room uuid := '20000000-0000-4000-8000-000000000004';
  v_user_one uuid := '00000000-0000-4000-8000-000000000001';
  v_user_two uuid := '00000000-0000-4000-8000-000000000002';
  v_user_three uuid := '00000000-0000-4000-8000-000000000003';
  v_user_four uuid := '00000000-0000-4000-8000-000000000004';
  v_first uuid;
  v_second uuid;
  v_turn uuid;
  v_player uuid;
  v_player_one uuid := '10000000-0000-4000-8000-000000000001';
  v_player_two uuid := '10000000-0000-4000-8000-000000000002';
  v_player_three uuid := '10000000-0000-4000-8000-000000000003';
  v_player_four uuid := '10000000-0000-4000-8000-000000000004';
  v_latest_player uuid;
  v_count integer;
  v_owner_count integer;
  v_position smallint;
  v_index integer;
  v_failed boolean;
  v_result jsonb;
BEGIN
  -- Migration and function ACL checks.
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'team_selections'
      AND column_name = 'batting_order_before' AND data_type = 'jsonb'
  ) THEN RAISE EXCEPTION 'Migration did not add batting_order_before'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'players'
      AND column_name = 'ipl_appearances' AND data_type = 'integer'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'players'
      AND column_name = 'is_overseas_season' AND data_type = 'smallint'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'players'
      AND column_name = 'eligibility_confidence' AND data_type = 'jsonb'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.triggers
    WHERE trigger_schema = 'public' AND event_object_table = 'team_selections'
      AND trigger_name = 'team_selections_verified_eligibility_before_insert'
  ) THEN RAISE EXCEPTION 'Verified player eligibility migration did not install'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc AS p
    WHERE p.oid = 'public.enforce_verified_player_eligibility()'::regprocedure
      AND p.prosecdef
      AND pg_get_userbyid(p.proowner) = 'postgres'
      AND COALESCE(p.proconfig, ARRAY[]::text[]) @> ARRAY['search_path=""']::text[]
  ) OR has_function_privilege('authenticated', 'public.enforce_verified_player_eligibility()', 'EXECUTE')
    OR has_function_privilege('anon', 'public.enforce_verified_player_eligibility()', 'EXECUTE')
    OR has_function_privilege('service_role', 'public.enforce_verified_player_eligibility()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Eligibility trigger function is not safely owned and restricted';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.select_draft_player_with_position_in_room(uuid,uuid,smallint,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.select_draft_player_with_position_in_room(uuid,uuid,smallint,text)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.select_draft_player_with_position_in_room(uuid,uuid,smallint,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'New picker execution grants are not restricted as expected';
  END IF;
  FOREACH v_signature IN ARRAY ARRAY[
    'public.get_room_join_preview(text)',
    'public.join_draft_room(text,text,text)',
    'public.resolve_draft_toss_in_room(uuid,text)',
    'public.select_draft_player_with_position_in_room(uuid,uuid,smallint,text)',
    'public.move_batting_position(uuid,uuid,smallint,text)',
    'public.swap_batting_positions(uuid,uuid,uuid)',
    'public.set_impact_batting_position(uuid,smallint)',
    'public.reorder_batting_order(uuid,jsonb)',
    'public.undo_latest_draft_pick_in_room(uuid)'
  ] LOOP
    IF NOT has_function_privilege('authenticated', v_signature, 'EXECUTE')
       OR has_function_privilege('anon', v_signature, 'EXECUTE')
       OR has_function_privilege('service_role', v_signature, 'EXECUTE') THEN
      RAISE EXCEPTION 'Incorrect RPC execution grant for %', v_signature;
    END IF;
  END LOOP;
  IF NOT has_function_privilege('authenticated', 'public.create_draft_room(text,text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.create_draft_room(text,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Existing room creation RPC grants changed unexpectedly';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_proc AS p
    JOIN pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY (ARRAY[
        'get_room_join_preview', 'join_draft_room', 'resolve_draft_toss_in_room',
        'select_draft_player_with_position_in_room', 'move_batting_position',
        'swap_batting_positions', 'set_impact_batting_position',
        'reorder_batting_order', 'undo_latest_draft_pick_in_room'
      ])
      AND (NOT p.prosecdef
        OR NOT (COALESCE(p.proconfig, ARRAY[]::text[]) @> ARRAY['search_path=""']::text[])
        OR pg_get_userbyid(p.proowner) <> 'postgres')
  ) THEN
    RAISE EXCEPTION 'A new RPC is not SECURITY DEFINER with the expected owner and empty search_path';
  END IF;
  IF has_function_privilege('authenticated', 'public.select_draft_player(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.resolve_draft_toss(text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.undo_latest_draft_pick()', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.select_draft_player(uuid)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.resolve_draft_toss(text)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.undo_latest_draft_pick()', 'EXECUTE') THEN
    RAISE EXCEPTION 'An ambiguous legacy RPC remains executable by authenticated';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.team_selections'::regclass) THEN
    RAISE EXCEPTION 'Team selections RLS is not enabled';
  END IF;

  -- The pre-migration 19C88C room has its complete roster already; the migration
  -- must close it and give each existing regular XI unique positions 1 through 11.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000011', true);
  IF NOT EXISTS (
    SELECT 1 FROM public.rooms
    WHERE room_code = '19C88C' AND status = 'completed' AND phase = 'completed'
      AND current_turn_user_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Existing room 19C88C was not reconciled to completed';
  END IF;
  IF (SELECT count(*) FROM public.team_selections AS s JOIN public.rooms AS r ON r.id = s.room_id WHERE r.room_code = '19C88C') <> 24
     OR EXISTS (
       SELECT 1 FROM public.team_selections AS s JOIN public.rooms AS r ON r.id = s.room_id
       WHERE r.room_code = '19C88C' AND s.selection_type = 'regular' AND s.batting_position IS NULL
     )
     OR EXISTS (
       SELECT 1 FROM public.team_selections AS s JOIN public.rooms AS r ON r.id = s.room_id
       WHERE r.room_code = '19C88C' AND s.selection_type = 'regular'
       GROUP BY s.user_id
       HAVING count(*) <> 11 OR count(DISTINCT s.batting_position) <> 11
          OR min(s.batting_position) <> 1 OR max(s.batting_position) <> 11
     ) THEN
    RAISE EXCEPTION 'Existing room 19C88C does not have collision-free backfilled XI positions';
  END IF;

  -- Explicitly cover both possible owners of the 22nd regular pick: seat 2
  -- when seat 1 picked first, and seat 1 when seat 2 picked first.
  PERFORM set_config('request.jwt.claim.sub', v_user_two::text, true);
  PERFORM public.undo_latest_draft_pick_in_room('20000000-0000-4000-8000-000000000006');
  IF (SELECT phase FROM public.rooms WHERE id = '20000000-0000-4000-8000-000000000006') <> 'regular'
     OR (SELECT current_turn_user_id FROM public.rooms WHERE id = '20000000-0000-4000-8000-000000000006') <> v_user_two
     OR (SELECT count(*) FROM public.team_selections WHERE room_id = '20000000-0000-4000-8000-000000000006') <> 21 THEN
    RAISE EXCEPTION 'Seat 2 could not undo its 22nd regular pick';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', v_user_one::text, true);
  PERFORM public.undo_latest_draft_pick_in_room('20000000-0000-4000-8000-000000000007');
  IF (SELECT phase FROM public.rooms WHERE id = '20000000-0000-4000-8000-000000000007') <> 'regular'
     OR (SELECT current_turn_user_id FROM public.rooms WHERE id = '20000000-0000-4000-8000-000000000007') <> v_user_one
     OR (SELECT count(*) FROM public.team_selections WHERE room_id = '20000000-0000-4000-8000-000000000007') <> 21 THEN
    RAISE EXCEPTION 'Seat 1 could not undo its 22nd regular pick';
  END IF;

  -- NULL and invalid toss choices cannot change the room. A valid toss changes
  -- only the explicitly supplied room, even though this user is in two rooms.
  PERFORM set_config('request.jwt.claim.sub', v_user_one::text, true);
  v_failed := false;
  BEGIN
    PERFORM public.resolve_draft_toss_in_room(v_room, NULL);
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'NULL toss choice was accepted'; END IF;
  v_failed := false;
  BEGIN
    PERFORM public.resolve_draft_toss_in_room(v_room, 'coin');
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Invalid toss choice was accepted'; END IF;
  IF (SELECT status FROM public.rooms WHERE id = v_room) <> 'toss'
     OR (SELECT toss_choice FROM public.rooms WHERE id = v_room) IS NOT NULL THEN
    RAISE EXCEPTION 'Invalid toss input changed room state';
  END IF;
  v_result := public.resolve_draft_toss_in_room(v_room, 'heads');
  SELECT first_picker_user_id INTO v_first FROM public.rooms WHERE id = v_room;
  IF (SELECT status FROM public.rooms WHERE id = v_room) <> 'drafting'
     OR (SELECT toss_result FROM public.rooms WHERE id = v_room) NOT IN ('heads', 'tails')
     OR v_result->>'first_picker_user_id' IS DISTINCT FROM v_first::text THEN
    RAISE EXCEPTION 'Valid toss did not initialize the explicit room correctly';
  END IF;
  SELECT user_id INTO v_second FROM public.room_members
    WHERE room_id = v_room AND user_id <> v_first;
  IF (SELECT status FROM public.rooms WHERE id = v_second_room) <> 'drafting'
     OR (SELECT count(*) FROM public.team_selections WHERE room_id = v_second_room) <> 0 THEN
    RAISE EXCEPTION 'Toss in one room changed another room';
  END IF;

  -- A user in two rooms can select in the requested room only. Duplicate
  -- selection is rejected even when the second caller is currently on turn.
  PERFORM set_config('request.jwt.claim.sub', v_user_one::text, true);
  PERFORM public.select_draft_player_with_position_in_room(
    v_second_room, '10000000-0000-4000-8000-000000000010', 1::smallint, 'shift'
  );
  IF (SELECT count(*) FROM public.team_selections WHERE room_id = v_room) <> 0
     OR (SELECT count(*) FROM public.team_selections WHERE room_id = v_second_room) <> 1 THEN
    RAISE EXCEPTION 'Room-scoped selection crossed room boundaries';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', v_first::text, true);
  PERFORM public.select_draft_player_with_position_in_room(v_room, v_player_one, 5::smallint, 'shift');
  PERFORM set_config('request.jwt.claim.sub', v_second::text, true);
  v_failed := false;
  BEGIN
    PERFORM public.select_draft_player_with_position_in_room(v_room, v_player_one, 1::smallint, 'shift');
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed OR (SELECT count(*) FROM public.team_selections WHERE room_id = v_room) <> 1 THEN
    RAISE EXCEPTION 'Duplicate player was accepted or modified the room';
  END IF;

  -- Missing or below-threshold facts fail closed before a draft selection is
  -- inserted. These are synthetic fixtures, not production player claims.
  PERFORM set_config('request.jwt.claim.sub', v_user_three::text, true);
  v_failed := false;
  BEGIN
    PERFORM public.select_draft_player_with_position_in_room(v_second_room,
      '10000000-0000-4000-8000-000000000059', 1::smallint, 'shift');
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed OR EXISTS (SELECT 1 FROM public.team_selections
      WHERE room_id = v_second_room AND player_id = '10000000-0000-4000-8000-000000000059') THEN
    RAISE EXCEPTION 'Player below 15 IPL appearances was accepted';
  END IF;
  v_failed := false;
  BEGIN
    PERFORM public.select_draft_player_with_position_in_room(v_second_room,
      '10000000-0000-4000-8000-000000000060', 1::smallint, 'shift');
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed OR EXISTS (SELECT 1 FROM public.team_selections
      WHERE room_id = v_second_room AND player_id = '10000000-0000-4000-8000-000000000060') THEN
    RAISE EXCEPTION 'Player with unverified metadata was accepted';
  END IF;

  -- The fifth overseas player is rejected in regular and Impact phases.
  PERFORM set_config('request.jwt.claim.sub', v_user_one::text, true);
  v_failed := false;
  BEGIN
    PERFORM public.select_draft_player_with_position_in_room(
      '20000000-0000-4000-8000-000000000008',
      '10000000-0000-4000-8000-000000000034', 5::smallint, 'shift'
    );
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed OR (SELECT count(*) FROM public.team_selections
      WHERE room_id = '20000000-0000-4000-8000-000000000008') <> 4 THEN
    RAISE EXCEPTION 'Fifth overseas regular selection was accepted or mutated the room';
  END IF;
  v_failed := false;
  BEGIN
    PERFORM public.select_draft_player_with_position_in_room(
      '20000000-0000-4000-8000-000000000009',
      '10000000-0000-4000-8000-000000000034', NULL, 'shift'
    );
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed OR EXISTS (SELECT 1 FROM public.team_selections
      WHERE room_id = '20000000-0000-4000-8000-000000000009'
        AND player_id = '10000000-0000-4000-8000-000000000034') THEN
    RAISE EXCEPTION 'Fifth overseas Impact Player was accepted';
  END IF;

  -- The 11th regular selection must complete an XI that includes a verified
  -- wicketkeeper. Rejection preserves the 10 existing regular picks.
  v_failed := false;
  BEGIN
    PERFORM public.select_draft_player_with_position_in_room(
      '20000000-0000-4000-8000-000000000010',
      '10000000-0000-4000-8000-000000000047', 11::smallint, 'shift'
    );
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed OR (SELECT count(*) FROM public.team_selections
      WHERE room_id = '20000000-0000-4000-8000-000000000010'
        AND selection_type = 'regular') <> 10 THEN
    RAISE EXCEPTION 'A regular XI without a wicketkeeper was accepted';
  END IF;
  PERFORM public.select_draft_player_with_position_in_room(
    '20000000-0000-4000-8000-000000000010',
    '10000000-0000-4000-8000-000000000050', 11::smallint, 'shift'
  );
  IF (SELECT count(*) FROM public.team_selections
      WHERE room_id = '20000000-0000-4000-8000-000000000010'
        AND selection_type = 'regular'
        AND player_id = '10000000-0000-4000-8000-000000000050') <> 1 THEN
    RAISE EXCEPTION 'A verified wicketkeeper could not complete the regular XI';
  END IF;

  -- Restore the main room turn used by the existing full draft scenarios.
  PERFORM set_config('request.jwt.claim.sub', v_second::text, true);
  PERFORM public.select_draft_player_with_position_in_room(v_room, v_player_two, 5::smallint, 'shift');
  PERFORM set_config('request.jwt.claim.sub', v_first::text, true);
  PERFORM public.select_draft_player_with_position_in_room(v_room, v_player_three, 5::smallint, 'shift');
  IF (SELECT batting_position FROM public.team_selections
      WHERE room_id = v_room AND user_id = v_first AND player_id = v_player_one) <> 6
     OR (SELECT batting_position FROM public.team_selections
      WHERE room_id = v_room AND user_id = v_first AND player_id = v_player_three) <> 5 THEN
    RAISE EXCEPTION 'Shift placement did not move the occupied batting position';
  END IF;

  -- Explicit swap with a newly drafted player, followed by snapshot restoration.
  PERFORM set_config('request.jwt.claim.sub', v_second::text, true);
  PERFORM public.select_draft_player_with_position_in_room(v_room, v_player_four, 5::smallint, 'swap');
  IF (SELECT batting_position FROM public.team_selections
      WHERE room_id = v_room AND user_id = v_second AND player_id = v_player_four) <> 5
     OR (SELECT batting_position FROM public.team_selections
      WHERE room_id = v_room AND user_id = v_second AND player_id = v_player_two) = 5 THEN
    RAISE EXCEPTION 'Swap placement did not displace the occupied player';
  END IF;
  PERFORM public.undo_latest_draft_pick_in_room(v_room);
  IF EXISTS (SELECT 1 FROM public.team_selections WHERE room_id = v_room AND player_id = v_player_four)
     OR (SELECT batting_position FROM public.team_selections
       WHERE room_id = v_room AND user_id = v_second AND player_id = v_player_two) <> 5 THEN
    RAISE EXCEPTION 'Undo did not restore the pre-swap lineup';
  END IF;

  -- The first team's shifted pick can be undone after the other team's later
  -- pick was itself undone. Its exact pre-pick batting position is restored.
  PERFORM set_config('request.jwt.claim.sub', v_first::text, true);
  PERFORM public.undo_latest_draft_pick_in_room(v_room);
  IF EXISTS (SELECT 1 FROM public.team_selections WHERE room_id = v_room AND player_id = v_player_three)
     OR (SELECT batting_position FROM public.team_selections
       WHERE room_id = v_room AND user_id = v_first AND player_id = v_player_one) <> 5 THEN
    RAISE EXCEPTION 'Undo did not restore the pre-shift lineup';
  END IF;

  -- Create a new pick, then change the lineup manually. Undo must reject rather
  -- than silently erase that later user edit.
  PERFORM public.select_draft_player_with_position_in_room(v_room, v_player_three, 5::smallint, 'shift');
  PERFORM set_config('request.jwt.claim.sub', v_second::text, true);
  PERFORM public.select_draft_player_with_position_in_room(v_room, v_player_four, 5::smallint, 'swap');
  PERFORM public.reorder_batting_order(v_room, jsonb_build_array(
    jsonb_build_object('player_id', v_player_two, 'batting_position', 3),
    jsonb_build_object('player_id', v_player_four, 'batting_position', 7)
  ));
  v_failed := false;
  BEGIN
    PERFORM public.reorder_batting_order(v_room, jsonb_build_array(
      jsonb_build_object('player_id', v_player_two, 'batting_position', 4),
      jsonb_build_object('player_id', v_player_four, 'batting_position', 4)
    ));
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed
     OR (SELECT batting_position FROM public.team_selections
       WHERE room_id = v_room AND user_id = v_second AND player_id = v_player_two) <> 3
     OR (SELECT batting_position FROM public.team_selections
       WHERE room_id = v_room AND user_id = v_second AND player_id = v_player_four) <> 7 THEN
    RAISE EXCEPTION 'Invalid reorder did not fail before changing positions';
  END IF;
  v_failed := false;
  BEGIN
    PERFORM public.undo_latest_draft_pick_in_room(v_room);
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Undo overwrote a post-pick manual batting-order edit'; END IF;
  IF (SELECT batting_position FROM public.team_selections
      WHERE room_id = v_room AND user_id = v_second AND player_id = v_player_two) <> 3
     OR (SELECT batting_position FROM public.team_selections
      WHERE room_id = v_room AND user_id = v_second AND player_id = v_player_four) <> 7 THEN
    RAISE EXCEPTION 'Rejected undo changed the manual batting order';
  END IF;

  -- After the opponent has made a later pick, the previous picker cannot undo.
  PERFORM set_config('request.jwt.claim.sub', v_first::text, true);
  v_failed := false;
  BEGIN
    PERFORM public.undo_latest_draft_pick_in_room(v_room);
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Undo after opponent selection was accepted'; END IF;

  -- Team-vs-Team franchise eligibility and distinct-franchise join validation.
  PERFORM set_config('request.jwt.claim.sub', v_user_one::text, true);
  v_failed := false;
  BEGIN
    PERFORM public.select_draft_player_with_position_in_room(v_team_room, v_player_two, 1::smallint, 'shift');
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed OR (SELECT count(*) FROM public.team_selections WHERE room_id = v_team_room) <> 0 THEN
    RAISE EXCEPTION 'Team-vs-Team selection accepted a player outside the chosen franchise';
  END IF;
  PERFORM public.select_draft_player_with_position_in_room(v_team_room, v_player_one, 1::smallint, 'shift');

  PERFORM set_config('request.jwt.claim.sub', v_user_two::text, true);
  v_failed := false;
  BEGIN
    PERFORM public.join_draft_room('JOIN04', 'Two', 'CSK');
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed OR (SELECT status FROM public.rooms WHERE id = v_join_room) <> 'waiting' THEN
    RAISE EXCEPTION 'Joining with the host franchise was accepted or changed the room';
  END IF;
  IF public.join_draft_room('JOIN04', 'Two', 'MI') <> v_join_room
     OR (SELECT status FROM public.rooms WHERE id = v_join_room) <> 'toss' THEN
    RAISE EXCEPTION 'Valid distinct-franchise join failed';
  END IF;

  -- Nonmember must not mutate another room.
  PERFORM set_config('request.jwt.claim.sub', v_user_four::text, true);
  v_failed := false;
  BEGIN
    PERFORM public.select_draft_player_with_position_in_room(v_room,
      '10000000-0000-4000-8000-000000000020', 1::smallint, 'shift');
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Nonmember selected in another room'; END IF;

  -- Finish the regular XI, checking the exact 22-pick phase transition.
  PERFORM set_config('request.jwt.claim.sub', v_user_one::text, true);
  v_index := 5;
  SELECT count(*) INTO v_count FROM public.team_selections WHERE room_id = v_room;
  WHILE v_count < 22 LOOP
    SELECT current_turn_user_id INTO v_turn FROM public.rooms WHERE id = v_room;
    SELECT count(*) + 1 INTO v_owner_count FROM public.team_selections
      WHERE room_id = v_room AND user_id = v_turn AND selection_type = 'regular';
    SELECT gs::smallint INTO v_position
    FROM generate_series(1, 11) AS gs
    WHERE NOT EXISTS (SELECT 1 FROM public.team_selections s
      WHERE s.room_id = v_room AND s.user_id = v_turn
        AND s.selection_type = 'regular' AND s.batting_position = gs)
    ORDER BY gs LIMIT 1;
    SELECT id INTO v_player FROM public.players ORDER BY id OFFSET v_index LIMIT 1;
    IF v_player IS NULL THEN RAISE EXCEPTION 'Test player fixture pool is too small'; END IF;
    PERFORM set_config('request.jwt.claim.sub', v_turn::text, true);
    PERFORM public.select_draft_player_with_position_in_room(v_room, v_player, v_position, 'shift');
    v_index := v_index + 1;
    SELECT count(*) INTO v_count FROM public.team_selections WHERE room_id = v_room;
  END LOOP;
  IF (SELECT phase FROM public.rooms WHERE id = v_room) <> 'impact'
     OR (SELECT current_turn_user_id FROM public.rooms WHERE id = v_room)
       <> (SELECT user_id FROM public.room_members WHERE room_id = v_room AND seat = 1)
     OR (SELECT count(*) FROM public.team_selections WHERE room_id = v_room AND selection_type = 'regular') <> 22 THEN
    RAISE EXCEPTION 'The 22nd regular pick did not enter Impact phase with seat 1 on turn';
  END IF;

  -- The 22nd picker can undo in the transition state even when seat 1 is also
  -- the current holder. Redo the same player to continue the Impact scenario.
  SELECT user_id INTO v_turn FROM public.team_selections
    WHERE room_id = v_room ORDER BY pick_order DESC LIMIT 1;
  SELECT player_id INTO v_latest_player FROM public.team_selections
    WHERE room_id = v_room ORDER BY pick_order DESC LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub', v_turn::text, true);
  PERFORM public.undo_latest_draft_pick_in_room(v_room);
  IF (SELECT phase FROM public.rooms WHERE id = v_room) <> 'regular'
     OR (SELECT count(*) FROM public.team_selections WHERE room_id = v_room AND selection_type = 'regular') <> 21 THEN
    RAISE EXCEPTION 'Undo of the 22nd regular pick did not restore regular phase';
  END IF;
  SELECT current_turn_user_id INTO v_turn FROM public.rooms WHERE id = v_room;
  SELECT count(*) + 1 INTO v_owner_count FROM public.team_selections
    WHERE room_id = v_room AND user_id = v_turn AND selection_type = 'regular';
  SELECT gs::smallint INTO v_position FROM generate_series(1, 11) AS gs
    WHERE NOT EXISTS (SELECT 1 FROM public.team_selections s WHERE s.room_id = v_room
      AND s.user_id = v_turn AND s.selection_type = 'regular' AND s.batting_position = gs)
    ORDER BY gs LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub', v_turn::text, true);
  PERFORM public.select_draft_player_with_position_in_room(v_room, v_latest_player, v_position, 'shift');
  IF (SELECT phase FROM public.rooms WHERE id = v_room) <> 'impact' THEN
    RAISE EXCEPTION 'Redo of the 22nd regular pick did not re-enter Impact phase';
  END IF;

  -- First Impact selection can be undone before the opponent selects. A new
  -- pair of Impact picks completes the room, and completed-room undo is denied.
  SELECT user_id INTO v_first FROM public.room_members WHERE room_id = v_room AND seat = 1;
  SELECT user_id INTO v_second FROM public.room_members WHERE room_id = v_room AND seat = 2;
  PERFORM set_config('request.jwt.claim.sub', v_first::text, true);
  PERFORM public.select_draft_player_with_position_in_room(v_room,
    '10000000-0000-4000-8000-000000000055', 8::smallint, 'shift');
  PERFORM public.set_impact_batting_position(v_room, 11::smallint);
  IF (SELECT batting_position FROM public.team_selections
      WHERE room_id = v_room AND user_id = v_first AND selection_type = 'impact') <> 11 THEN
    RAISE EXCEPTION 'Impact Player planned batting position was not stored';
  END IF;
  PERFORM public.undo_latest_draft_pick_in_room(v_room);
  IF (SELECT count(*) FROM public.team_selections WHERE room_id = v_room AND selection_type = 'impact') <> 0
     OR (SELECT phase FROM public.rooms WHERE id = v_room) <> 'impact' THEN
    RAISE EXCEPTION 'First Impact undo did not restore the Impact phase';
  END IF;
  PERFORM public.select_draft_player_with_position_in_room(v_room,
    '10000000-0000-4000-8000-000000000055', 8::smallint, 'shift');
  PERFORM set_config('request.jwt.claim.sub', v_second::text, true);
  PERFORM public.select_draft_player_with_position_in_room(v_room,
    '10000000-0000-4000-8000-000000000056', 9::smallint, 'shift');
  IF (SELECT status FROM public.rooms WHERE id = v_room) <> 'completed'
     OR (SELECT current_turn_user_id FROM public.rooms WHERE id = v_room) IS NOT NULL
     OR (SELECT count(*) FROM public.team_selections WHERE room_id = v_room AND selection_type = 'impact') <> 2 THEN
    RAISE EXCEPTION 'Two Impact picks did not complete the room';
  END IF;
  v_failed := false;
  BEGIN
    PERFORM public.undo_latest_draft_pick_in_room(v_room);
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Undo in a completed room was accepted'; END IF;
END;
$integration$;

RESET ROLE;
SET LOCAL ROLE anon;
DO $anonymous$
DECLARE
  v_failed boolean := false;
BEGIN
  IF (SELECT count(*) FROM public.rooms) <> 0 THEN
    RAISE EXCEPTION 'Anonymous role can read private rooms';
  END IF;
  BEGIN
    PERFORM public.resolve_draft_toss_in_room(
      '20000000-0000-4000-8000-000000000001', 'heads'
    );
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Anonymous role executed a protected RPC'; END IF;
END;
$anonymous$;

RESET ROLE;
SET LOCAL ROLE authenticated;
DO $write_policy$
DECLARE
  v_failed boolean := false;
BEGIN
  BEGIN
    INSERT INTO public.rooms(room_code, mode, host_user_id)
      VALUES ('NOINSERT', 'all_teams', '00000000-0000-4000-8000-000000000004');
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Authenticated direct room insert bypassed RLS'; END IF;
END;
$write_policy$;

RESET ROLE;
SET LOCAL ROLE service_role;
DO $service_role$
DECLARE
  v_failed boolean := false;
BEGIN
  BEGIN
    PERFORM public.resolve_draft_toss_in_room(
      '20000000-0000-4000-8000-000000000001', 'heads'
    );
  EXCEPTION WHEN OTHERS THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'service_role unexpectedly executed an authenticated-only RPC'; END IF;
END;
$service_role$;

ROLLBACK;
