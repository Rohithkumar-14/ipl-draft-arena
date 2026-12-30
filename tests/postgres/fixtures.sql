-- Disposable fixtures only. Stable UUIDs make SQL assertions readable.
BEGIN;

INSERT INTO auth.users(id) VALUES
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002'),
  ('00000000-0000-4000-8000-000000000003'),
  ('00000000-0000-4000-8000-000000000004');

INSERT INTO public.franchises(id, name, short_name) VALUES
  ('CSK', 'Chennai Super Kings', 'CSK'),
  ('MI', 'Mumbai Indians', 'MI'),
  ('RCB', 'Royal Challengers Bengaluru', 'RCB');

INSERT INTO public.players(id, canonical_name, full_name, role)
SELECT
  ('10000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid,
  'test_player_' || lpad(g::text, 2, '0'),
  'Integration Player ' || g,
  CASE WHEN g % 5 = 0 THEN 'Wicketkeeper' ELSE 'Batter' END
FROM generate_series(1, 60) AS g;

-- Explicitly synthetic metadata for disposable integration fixtures. Player 59
-- is below the eligibility threshold; player 60 stays unverified to exercise
-- the fail-closed path. These values are never production player data.
UPDATE public.players AS p
SET nationality = CASE WHEN p.canonical_name IN (
      'test_player_30', 'test_player_31', 'test_player_32', 'test_player_33', 'test_player_34'
    ) THEN 'Australia' ELSE 'India' END,
    ipl_appearances = CASE WHEN p.canonical_name = 'test_player_59' THEN 14 ELSE 25 END,
    is_overseas = p.canonical_name IN (
      'test_player_30', 'test_player_31', 'test_player_32', 'test_player_33', 'test_player_34'
    ),
    is_overseas_season = 2024,
    overseas_classification_status = 'verified',
    overseas_classification_source_url = 'https://test.invalid/fixtures/overseas',
    overseas_classification_evidence = 'Synthetic 2024 IPL registration evidence for isolated tests.',
    is_wicketkeeper = p.canonical_name ~ 'test_player_(05|10|15|20|25|35|40|45|50|55)$',
    eligibility_sources = jsonb_build_object(
      'nationality', 'https://test.invalid/fixtures/nationality',
      'ipl_appearances', 'https://test.invalid/fixtures/appearances',
      'is_overseas', 'https://test.invalid/fixtures/overseas',
      'is_overseas_season', 'https://test.invalid/fixtures/overseas-season',
      'is_wicketkeeper', 'https://test.invalid/fixtures/wicketkeeper'
    ),
    eligibility_confidence = jsonb_build_object(
      'nationality', 'medium',
      'ipl_appearances', 'high',
      'is_overseas', 'medium',
      'is_wicketkeeper', 'medium'
    ),
    eligibility_verified_at = now()
WHERE p.canonical_name <> 'test_player_60';

DO $classification_constraints$
DECLARE
  v_failed boolean;
BEGIN
  v_failed := false;
  BEGIN
    UPDATE public.players
    SET is_overseas_season = NULL,
        eligibility_sources = eligibility_sources - 'is_overseas_season'
    WHERE canonical_name = 'test_player_01';
  EXCEPTION WHEN check_violation THEN v_failed := true;
  END;
  IF v_failed THEN RAISE EXCEPTION 'Verified classification with optional season missing was rejected'; END IF;

  v_failed := false;
  BEGIN
    UPDATE public.players SET is_overseas = true
    WHERE canonical_name = 'test_player_01';
  EXCEPTION WHEN check_violation THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Indian nationality with overseas classification passed its check'; END IF;

  v_failed := false;
  BEGIN
    UPDATE public.players
    SET eligibility_confidence = eligibility_confidence - 'nationality'
    WHERE canonical_name = 'test_player_01';
  EXCEPTION WHEN check_violation THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Verified eligibility without nationality confidence passed its check'; END IF;

  v_failed := false;
  BEGIN
    UPDATE public.players SET overseas_classification_source_url = NULL
    WHERE canonical_name = 'test_player_01';
  EXCEPTION WHEN check_violation THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Verified classification without source passed its check'; END IF;

  v_failed := false;
  BEGIN
    UPDATE public.players SET overseas_classification_status = 'conflict'
    WHERE canonical_name = 'test_player_01';
  EXCEPTION WHEN check_violation THEN v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Conflicting classification was accepted as verified'; END IF;
END;
$classification_constraints$;

INSERT INTO public.player_franchises(player_id, franchise_id)
VALUES
  ('10000000-0000-4000-8000-000000000001', 'CSK'),
  ('10000000-0000-4000-8000-000000000002', 'MI');

INSERT INTO public.rooms(id, room_code, mode, status, host_user_id, current_turn_user_id)
VALUES
  ('20000000-0000-4000-8000-000000000001', 'TOSS01', 'all_teams', 'toss', '00000000-0000-4000-8000-000000000001', NULL),
  ('20000000-0000-4000-8000-000000000002', 'ROOM02', 'all_teams', 'drafting', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000003', 'TEAM03', 'team_vs_team', 'drafting', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000004', 'JOIN04', 'team_vs_team', 'waiting', '00000000-0000-4000-8000-000000000001', NULL),
  ('20000000-0000-4000-8000-000000000005', 'RACE05', 'all_teams', 'drafting', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000003'),
  ('20000000-0000-4000-8000-000000000006', 'UNDO06', 'all_teams', 'drafting', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000007', 'UNDO07', 'all_teams', 'drafting', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000008', 'OVER08', 'all_teams', 'drafting', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000009', 'IMPO09', 'all_teams', 'drafting', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000010', 'KEEP10', 'all_teams', 'drafting', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001');

INSERT INTO public.room_members(room_id, user_id, seat, display_name, franchise_id)
VALUES
  ('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 1, 'One', NULL),
  ('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 2, 'Two', NULL),
  ('20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 1, 'One', NULL),
  ('20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003', 2, 'Three', NULL),
  ('20000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 1, 'One', 'CSK'),
  ('20000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002', 2, 'Two', 'MI'),
  ('20000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001', 1, 'One', 'CSK'),
  ('20000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000003', 1, 'Three', NULL),
  ('20000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000004', 2, 'Four', NULL),
  ('20000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000001', 1, 'One', NULL),
  ('20000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000002', 2, 'Two', NULL),
  ('20000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000001', 1, 'One', NULL),
  ('20000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000002', 2, 'Two', NULL),
  ('20000000-0000-4000-8000-000000000008', '00000000-0000-4000-8000-000000000001', 1, 'One', NULL),
  ('20000000-0000-4000-8000-000000000008', '00000000-0000-4000-8000-000000000002', 2, 'Two', NULL),
  ('20000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000001', 1, 'One', NULL),
  ('20000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000002', 2, 'Two', NULL),
  ('20000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000001', 1, 'One', NULL),
  ('20000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000002', 2, 'Two', NULL);

INSERT INTO public.team_selections(room_id, user_id, player_id, selection_type, pick_number)
SELECT '20000000-0000-4000-8000-000000000008', '00000000-0000-4000-8000-000000000001',
  ('10000000-0000-4000-8000-' || lpad((g + 29)::text, 12, '0'))::uuid, 'regular', g::smallint
FROM generate_series(1, 4) AS g;
INSERT INTO public.team_selections(room_id, user_id, player_id, selection_type, pick_number)
SELECT '20000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000001',
  ('10000000-0000-4000-8000-' || lpad((g + 29)::text, 12, '0'))::uuid, 'regular', g::smallint
FROM generate_series(1, 4) AS g;
UPDATE public.rooms SET phase = 'impact'
WHERE id = '20000000-0000-4000-8000-000000000009';
INSERT INTO public.team_selections(room_id, user_id, player_id, selection_type, pick_number)
SELECT '20000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000001',
  ('10000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'regular', row_number() OVER (ORDER BY g)::smallint
FROM unnest(ARRAY[36, 37, 38, 39, 41, 42, 43, 44, 46, 48]) AS g;

-- Seed the pre-transition state and its 22nd pick so both seat combinations
-- exercise the real undo validator with a legacy selection lacking snapshots.
INSERT INTO public.team_selections(room_id, user_id, player_id, selection_type, pick_number)
SELECT '20000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000001',
  ('10000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'regular', g::smallint
FROM generate_series(1, 11) AS g;
INSERT INTO public.team_selections(room_id, user_id, player_id, selection_type, pick_number)
SELECT '20000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000002',
  ('10000000-0000-4000-8000-' || lpad((g + 11)::text, 12, '0'))::uuid, 'regular', g::smallint
FROM generate_series(1, 10) AS g;
INSERT INTO public.team_selections(room_id, user_id, player_id, selection_type, pick_number)
VALUES ('20000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000022', 'regular', 11);

INSERT INTO public.team_selections(room_id, user_id, player_id, selection_type, pick_number)
SELECT '20000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000002',
  ('10000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'regular', g::smallint
FROM generate_series(1, 11) AS g;
INSERT INTO public.team_selections(room_id, user_id, player_id, selection_type, pick_number)
SELECT '20000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000001',
  ('10000000-0000-4000-8000-' || lpad((g + 11)::text, 12, '0'))::uuid, 'regular', g::smallint
FROM generate_series(1, 10) AS g;
INSERT INTO public.team_selections(room_id, user_id, player_id, selection_type, pick_number)
VALUES ('20000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000022', 'regular', 11);

UPDATE public.rooms SET phase = 'impact'
WHERE id IN ('20000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000007');

COMMIT;
