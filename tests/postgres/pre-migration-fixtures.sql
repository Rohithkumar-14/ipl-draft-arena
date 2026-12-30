-- Existing-database simulation, loaded before pending migrations in a disposable DB.
BEGIN;

INSERT INTO auth.users(id) VALUES
  ('00000000-0000-4000-8000-000000000011'),
  ('00000000-0000-4000-8000-000000000012');

INSERT INTO public.players(id, canonical_name, full_name, role)
VALUES
  ('b3fb1c3b-09f1-4057-8063-938ebe7cc034', 'legacy_a_ashish_reddy', 'A Ashish Reddy', 'Batter'),
  ('73d08213-040e-4678-ac16-9c5257db22d0', 'legacy_a_badoni', 'A Badoni', 'Batter'),
  ('b885d941-3111-42c8-8f83-50114e8fe1d7', 'legacy_a_kamboj', 'A Kamboj', 'Batter'),
  ('93ddcc05-9743-43a3-bddf-e3e360392c46', 'legacy_a_kumble', 'A Kumble', 'Batter'),
  ('ded9856b-86b2-482b-b64a-b1281e20b87d', 'legacy_a_manohar', 'A Manohar', 'Batter'),
  ('ea9e92da-6292-4c3c-a2e9-fb31dcef0ebd', 'legacy_a_mishra', 'A Mishra', 'Batter'),
  ('a14edb2a-6ccb-480d-a73f-7bc543d5f062', 'legacy_a_mithun', 'A Mithun', 'Batter'),
  ('90da4108-545d-4184-8ca7-929573cbb012', 'legacy_a_nehra', 'A Nehra', 'Batter'),
  ('a3339ef7-dac6-4dbc-9cd7-e4feeecefef1', 'legacy_a_raghuvanshi', 'A Raghuvanshi', 'Batter'),
  ('ec5ad192-f8e3-452d-8585-4b48e247fc48', 'legacy_a_singh', 'A Singh', 'Batter'),
  ('4882d140-f61a-4b3a-982d-95a2530445ff', 'legacy_abishek_porel', 'Abishek Porel', 'Wicketkeeper'),
  ('d8842a53-3dda-4e51-9b4b-423029841ff6', 'legacy_aa_jhunjhunwala', 'AA Jhunjhunwala', 'Batter'),
  ('568d41c4-3042-4db1-b82d-fca43858625c', 'legacy_ab_agarkar', 'AB Agarkar', 'Batter'),
  ('7eae2fc3-b846-4438-83aa-21392cfde987', 'legacy_ab_dinda', 'AB Dinda', 'Batter'),
  ('7e7e95e7-d134-4f93-8901-096fdcb3298c', 'legacy_abdul_samad', 'Abdul Samad', 'Batter'),
  ('76620b13-b419-4c34-b946-0e2e536c38c2', 'legacy_abhishek_sharma', 'Abhishek Sharma', 'Batter'),
  ('660c5ba1-6680-4207-96dc-80705c24781a', 'legacy_akash_madhwal', 'Akash Madhwal', 'Batter'),
  ('0471675c-7122-4452-9e7c-8a20a8f5e726', 'legacy_al_menaria', 'AL Menaria', 'Batter'),
  ('ad9db037-c8d3-4668-b8fe-3f9dd89f573e', 'legacy_am_nayar', 'AM Nayar', 'Batter'),
  ('8f741009-ecac-4200-9690-2124f06d3993', 'legacy_am_rahane', 'AM Rahane', 'Batter'),
  ('2b013796-8ad6-40c5-8022-b11b12ba9b9d', 'legacy_an_ahmed', 'AN Ahmed', 'Batter'),
  ('5b253e63-cde7-43b9-81f6-c438087147d8', 'legacy_anuj_rawat', 'Anuj Rawat', 'Wicketkeeper'),
  ('a42f3fa2-d76a-404a-9d4f-fcce74b74e2a', 'legacy_aniket_verma', 'Aniket Verma', 'Batter'),
  ('e40f7b2a-949e-4108-b605-11736d270eff', 'legacy_ankit_sharma', 'Ankit Sharma', 'Batter');

INSERT INTO public.rooms(id, room_code, mode, status, phase, host_user_id, current_turn_user_id)
VALUES (
  '20000000-0000-4000-8000-000000000011', '19C88C', 'all_teams', 'drafting', 'impact',
  '00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000011'
);
INSERT INTO public.room_members(room_id, user_id, seat, display_name)
VALUES
  ('20000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000011', 1, 'Legacy One'),
  ('20000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000012', 2, 'Legacy Two');

WITH player_ids(id, player_id) AS (
  VALUES
    (1, 'b3fb1c3b-09f1-4057-8063-938ebe7cc034'::uuid),
    (2, '73d08213-040e-4678-ac16-9c5257db22d0'::uuid),
    (3, 'b885d941-3111-42c8-8f83-50114e8fe1d7'::uuid),
    (4, '93ddcc05-9743-43a3-bddf-e3e360392c46'::uuid),
    (5, 'ded9856b-86b2-482b-b64a-b1281e20b87d'::uuid),
    (6, 'ea9e92da-6292-4c3c-a2e9-fb31dcef0ebd'::uuid),
    (7, 'a14edb2a-6ccb-480d-a73f-7bc543d5f062'::uuid),
    (8, '90da4108-545d-4184-8ca7-929573cbb012'::uuid),
    (9, 'a3339ef7-dac6-4dbc-9cd7-e4feeecefef1'::uuid),
    (10, 'ec5ad192-f8e3-452d-8585-4b48e247fc48'::uuid),
    (11, '4882d140-f61a-4b3a-982d-95a2530445ff'::uuid),
    (12, 'd8842a53-3dda-4e51-9b4b-423029841ff6'::uuid),
    (13, '568d41c4-3042-4db1-b82d-fca43858625c'::uuid),
    (14, '7eae2fc3-b846-4438-83aa-21392cfde987'::uuid),
    (15, '7e7e95e7-d134-4f93-8901-096fdcb3298c'::uuid),
    (16, '76620b13-b419-4c34-b946-0e2e536c38c2'::uuid),
    (17, '660c5ba1-6680-4207-96dc-80705c24781a'::uuid),
    (18, '0471675c-7122-4452-9e7c-8a20a8f5e726'::uuid),
    (19, 'ad9db037-c8d3-4668-b8fe-3f9dd89f573e'::uuid),
    (20, '8f741009-ecac-4200-9690-2124f06d3993'::uuid),
    (21, '2b013796-8ad6-40c5-8022-b11b12ba9b9d'::uuid),
    (22, '5b253e63-cde7-43b9-81f6-c438087147d8'::uuid),
    (23, 'a42f3fa2-d76a-404a-9d4f-fcce74b74e2a'::uuid),
    (24, 'e40f7b2a-949e-4108-b605-11736d270eff'::uuid)
)
INSERT INTO public.team_selections(room_id, user_id, player_id, selection_type, pick_number)
SELECT '20000000-0000-4000-8000-000000000011'::uuid,
  CASE WHEN p.id <= 11 OR p.id = 23 THEN '00000000-0000-4000-8000-000000000011'::uuid
       ELSE '00000000-0000-4000-8000-000000000012'::uuid END,
  p.player_id,
  CASE WHEN p.id <= 22 THEN 'regular' ELSE 'impact' END,
  CASE WHEN p.id <= 11 THEN p.id::smallint
       WHEN p.id <= 22 THEN (p.id - 11)::smallint
       ELSE 1::smallint END
FROM player_ids AS p;

COMMIT;
