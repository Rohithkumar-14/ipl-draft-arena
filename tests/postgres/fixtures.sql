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
  ('20000000-0000-4000-8000-000000000007', 'UNDO07', 'all_teams', 'drafting', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001');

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
  ('20000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000002', 2, 'Two', NULL);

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
