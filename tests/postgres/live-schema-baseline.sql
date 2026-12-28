-- Test-only baseline reconstructed from read-only catalog results for the
-- deployed IPL Draft Arena schema. This file is used only by the disposable
-- GitHub Actions PostgreSQL service; it contains no production rows/secrets.
-- Keep it limited to objects needed by the migration and its integration tests.

BEGIN;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'supabase_auth_admin') THEN
    CREATE ROLE supabase_auth_admin NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_user') THEN
    CREATE ROLE dashboard_user NOLOGIN;
  END IF;
END;
$roles$;

CREATE SCHEMA auth AUTHORIZATION supabase_auth_admin;
CREATE SCHEMA private AUTHORIZATION postgres;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role, dashboard_user;
GRANT USAGE ON SCHEMA private TO authenticated;

-- This matches the deployed auth.uid() claim lookup used by the RPCs.
CREATE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $function$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$function$;
ALTER FUNCTION auth.uid() OWNER TO supabase_auth_admin;
GRANT EXECUTE ON FUNCTION auth.uid() TO PUBLIC, dashboard_user;

CREATE TABLE auth.users (
  id uuid PRIMARY KEY
);

CREATE TABLE public.franchises (
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  short_name text NOT NULL UNIQUE,
  logo_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  canonical_name text NOT NULL UNIQUE,
  full_name text,
  role text,
  batting_style text,
  bowling_style text,
  image_url text,
  data_source text,
  source_player_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT players_role_check
    CHECK (role = ANY (ARRAY['Batter', 'Bowler', 'All-rounder', 'Wicketkeeper']::text[]))
);

CREATE TABLE public.player_franchises (
  player_id uuid NOT NULL,
  franchise_id text NOT NULL,
  first_season integer,
  last_season integer,
  seasons integer[] NOT NULL DEFAULT '{}'::integer[],
  evidence_source text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT player_franchises_pkey PRIMARY KEY (player_id, franchise_id),
  CONSTRAINT player_franchises_first_season_check CHECK (first_season IS NULL OR first_season >= 2008),
  CONSTRAINT player_franchises_last_season_check CHECK (last_season IS NULL OR last_season >= 2008),
  CONSTRAINT player_franchises_player_id_fkey FOREIGN KEY (player_id)
    REFERENCES public.players(id) ON DELETE CASCADE,
  CONSTRAINT player_franchises_franchise_id_fkey FOREIGN KEY (franchise_id)
    REFERENCES public.franchises(id) ON DELETE RESTRICT
);

CREATE TABLE public.rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code text NOT NULL UNIQUE,
  mode text NOT NULL,
  status text NOT NULL DEFAULT 'waiting',
  phase text NOT NULL DEFAULT 'regular',
  host_user_id uuid NOT NULL,
  toss_choice text,
  toss_result text,
  first_picker_user_id uuid,
  current_turn_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rooms_mode_check CHECK (mode = ANY (ARRAY['all_teams', 'team_vs_team']::text[])),
  CONSTRAINT rooms_status_check CHECK (status = ANY (ARRAY['waiting', 'toss', 'drafting', 'completed']::text[])),
  CONSTRAINT rooms_phase_check CHECK (phase = ANY (ARRAY['regular', 'impact', 'completed']::text[])),
  CONSTRAINT rooms_toss_choice_check CHECK (toss_choice = ANY (ARRAY['heads', 'tails']::text[])),
  CONSTRAINT rooms_toss_result_check CHECK (toss_result = ANY (ARRAY['heads', 'tails']::text[])),
  CONSTRAINT rooms_host_user_id_fkey FOREIGN KEY (host_user_id)
    REFERENCES auth.users(id) ON DELETE RESTRICT,
  CONSTRAINT rooms_first_picker_user_id_fkey FOREIGN KEY (first_picker_user_id)
    REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT rooms_current_turn_user_id_fkey FOREIGN KEY (current_turn_user_id)
    REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE TABLE public.room_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL,
  user_id uuid NOT NULL,
  seat smallint NOT NULL,
  display_name text,
  franchise_id text,
  joined_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT room_members_seat_check CHECK (seat = ANY (ARRAY[1, 2]::smallint[])),
  CONSTRAINT room_members_room_id_seat_key UNIQUE (room_id, seat),
  CONSTRAINT room_members_room_id_user_id_key UNIQUE (room_id, user_id),
  CONSTRAINT room_members_room_id_fkey FOREIGN KEY (room_id)
    REFERENCES public.rooms(id) ON DELETE CASCADE,
  CONSTRAINT room_members_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT room_members_franchise_id_fkey FOREIGN KEY (franchise_id)
    REFERENCES public.franchises(id) ON DELETE RESTRICT
);

CREATE TABLE public.team_selections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL,
  user_id uuid NOT NULL,
  player_id uuid NOT NULL,
  selection_type text NOT NULL,
  pick_number smallint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  pick_order bigint GENERATED ALWAYS AS IDENTITY,
  CONSTRAINT team_selections_selection_type_check
    CHECK (selection_type = ANY (ARRAY['regular', 'impact']::text[])),
  CONSTRAINT team_selections_pick_number_check CHECK (pick_number >= 1 AND pick_number <= 11),
  CONSTRAINT team_selections_room_id_user_id_selection_type_pick_number_key
    UNIQUE (room_id, user_id, selection_type, pick_number),
  CONSTRAINT team_selections_room_id_player_id_key UNIQUE (room_id, player_id),
  CONSTRAINT team_selections_room_id_fkey FOREIGN KEY (room_id)
    REFERENCES public.rooms(id) ON DELETE CASCADE,
  CONSTRAINT team_selections_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES auth.users(id) ON DELETE RESTRICT,
  CONSTRAINT team_selections_player_id_fkey FOREIGN KEY (player_id)
    REFERENCES public.players(id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX team_selections_pick_order_uidx ON public.team_selections (pick_order);
CREATE INDEX room_members_user_id_idx ON public.room_members (user_id);
CREATE INDEX team_selections_room_type_idx ON public.team_selections (room_id, selection_type);
CREATE INDEX team_selections_room_user_idx ON public.team_selections (room_id, user_id);

CREATE FUNCTION private.is_room_member(target_room_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.room_members AS rm
    WHERE rm.room_id = target_room_id
      AND rm.user_id = (SELECT auth.uid())
  );
$function$;
REVOKE ALL ON FUNCTION private.is_room_member(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION private.is_room_member(uuid) TO authenticated;

ALTER TABLE public.franchises ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_franchises ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_selections ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Franchises are readable by everyone" ON public.franchises
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Players are readable by everyone" ON public.players
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Player franchise history is readable by everyone" ON public.player_franchises
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Room members can view their rooms" ON public.rooms
  FOR SELECT TO authenticated USING (private.is_room_member(id));
CREATE POLICY "Members can view members in their rooms" ON public.room_members
  FOR SELECT TO authenticated USING (private.is_room_member(room_id));
CREATE POLICY "Members can view selections in their rooms" ON public.team_selections
  FOR SELECT TO authenticated USING (private.is_room_member(room_id));

-- Live catalog inspection showed broad table ACLs, with RLS policies providing
-- the client-facing write protection. Reproduce that distinction in tests.
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- Existing RPC definitions captured from pg_get_functiondef before the new
-- migration. They are retained here so CREATE OR REPLACE and legacy revokes
-- are tested against the actual deployed signatures and return types.
CREATE FUNCTION public.create_draft_room(
  p_mode text, p_display_name text, p_franchise_id text DEFAULT NULL::text
)
RETURNS TABLE(room_id uuid, room_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_room_id uuid;
  v_code text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;
  IF p_mode NOT IN ('all_teams', 'team_vs_team') THEN RAISE EXCEPTION 'Invalid game mode'; END IF;
  IF nullif(trim(p_display_name), '') IS NULL THEN RAISE EXCEPTION 'Enter a display name'; END IF;
  IF p_mode = 'team_vs_team' AND p_franchise_id IS NULL THEN RAISE EXCEPTION 'Choose your franchise'; END IF;
  IF p_mode = 'all_teams' AND p_franchise_id IS NOT NULL THEN RAISE EXCEPTION 'Franchise is not used in All Teams mode'; END IF;
  LOOP
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.rooms AS r WHERE r.room_code = v_code);
  END LOOP;
  INSERT INTO public.rooms(room_code, mode, status, host_user_id)
  VALUES (v_code, p_mode, 'waiting', v_user) RETURNING id INTO v_room_id;
  INSERT INTO public.room_members(room_id, user_id, seat, display_name, franchise_id)
  VALUES (v_room_id, v_user, 1, trim(p_display_name), p_franchise_id);
  RETURN QUERY SELECT v_room_id, v_code;
END;
$function$;

CREATE FUNCTION public.join_draft_room(
  p_room_code text, p_display_name text, p_franchise_id text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_room public.rooms%ROWTYPE;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;
  IF nullif(trim(p_display_name), '') IS NULL THEN RAISE EXCEPTION 'Enter a display name'; END IF;
  SELECT * INTO v_room FROM public.rooms
    WHERE room_code = upper(trim(p_room_code)) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Room code not found'; END IF;
  IF v_room.status <> 'waiting' THEN RAISE EXCEPTION 'This room is no longer waiting for a player'; END IF;
  IF EXISTS (SELECT 1 FROM public.room_members WHERE room_id = v_room.id AND user_id = v_user) THEN
    RAISE EXCEPTION 'You are already in this room';
  END IF;
  IF (SELECT count(*) FROM public.room_members WHERE room_id = v_room.id) >= 2 THEN
    RAISE EXCEPTION 'This room is full';
  END IF;
  IF v_room.mode = 'team_vs_team' AND p_franchise_id IS NULL THEN RAISE EXCEPTION 'Choose your franchise'; END IF;
  IF v_room.mode = 'all_teams' AND p_franchise_id IS NOT NULL THEN RAISE EXCEPTION 'Franchise is not used in All Teams mode'; END IF;
  INSERT INTO public.room_members(room_id, user_id, seat, display_name, franchise_id)
  VALUES (v_room.id, v_user, 2, trim(p_display_name), p_franchise_id);
  UPDATE public.rooms SET status = 'toss', updated_at = now() WHERE id = v_room.id;
  RETURN v_room.id;
END;
$function$;

CREATE FUNCTION public.resolve_draft_toss(p_choice text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_room public.rooms%ROWTYPE;
  v_other uuid;
  v_result text;
  v_first uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;
  IF p_choice NOT IN ('heads', 'tails') THEN RAISE EXCEPTION 'Choose heads or tails'; END IF;
  SELECT r.* INTO v_room FROM public.rooms AS r
    WHERE r.id IN (SELECT rm.room_id FROM public.room_members AS rm WHERE rm.user_id = v_user)
      AND r.status = 'toss' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No room is ready for the toss'; END IF;
  IF v_room.host_user_id <> v_user THEN RAISE EXCEPTION 'Only the host can call the toss'; END IF;
  SELECT user_id INTO v_other FROM public.room_members
    WHERE room_id = v_room.id AND user_id <> v_user;
  v_result := CASE WHEN random() < 0.5 THEN 'heads' ELSE 'tails' END;
  v_first := CASE WHEN p_choice = v_result THEN v_user ELSE v_other END;
  UPDATE public.rooms SET toss_choice = p_choice, toss_result = v_result,
    first_picker_user_id = v_first, current_turn_user_id = v_first,
    status = 'drafting', phase = 'regular', updated_at = now()
    WHERE id = v_room.id;
  RETURN jsonb_build_object('result', v_result, 'first_picker_user_id', v_first);
END;
$function$;

CREATE FUNCTION public.select_draft_player(p_player_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_room public.rooms%ROWTYPE;
  v_member public.room_members%ROWTYPE;
  v_opponent uuid;
  v_count integer;
  v_pick_number integer;
  v_kind text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;
  SELECT r.* INTO v_room FROM public.rooms AS r
    JOIN public.room_members AS rm ON rm.room_id = r.id
    WHERE rm.user_id = v_user AND r.status = 'drafting' FOR UPDATE OF r;
  IF NOT FOUND THEN RAISE EXCEPTION 'You are not in an active draft'; END IF;
  IF v_room.current_turn_user_id <> v_user THEN RAISE EXCEPTION 'It is not your turn'; END IF;
  SELECT * INTO v_member FROM public.room_members WHERE room_id = v_room.id AND user_id = v_user;
  SELECT user_id INTO v_opponent FROM public.room_members WHERE room_id = v_room.id AND user_id <> v_user;
  IF NOT EXISTS (SELECT 1 FROM public.players WHERE id = p_player_id) THEN RAISE EXCEPTION 'Player not found'; END IF;
  IF v_room.mode = 'team_vs_team' AND NOT EXISTS (
    SELECT 1 FROM public.player_franchises AS pf
      WHERE pf.player_id = p_player_id AND pf.franchise_id = v_member.franchise_id
  ) THEN RAISE EXCEPTION 'This player has not represented your selected franchise'; END IF;
  v_kind := v_room.phase;
  IF v_kind NOT IN ('regular', 'impact') THEN RAISE EXCEPTION 'Draft is complete'; END IF;
  SELECT count(*) INTO v_count FROM public.team_selections
    WHERE room_id = v_room.id AND user_id = v_user AND selection_type = v_kind;
  IF v_kind = 'regular' AND v_count >= 11 THEN RAISE EXCEPTION 'Your XI is already complete'; END IF;
  IF v_kind = 'impact' AND v_count >= 1 THEN RAISE EXCEPTION 'You already selected your Impact Player'; END IF;
  v_pick_number := v_count + 1;
  INSERT INTO public.team_selections(room_id, user_id, player_id, selection_type, pick_number)
    VALUES (v_room.id, v_user, p_player_id, v_kind, v_pick_number);
  IF v_kind = 'regular' THEN
    SELECT count(*) INTO v_count FROM public.team_selections
      WHERE room_id = v_room.id AND selection_type = 'regular';
    IF v_count = 22 THEN
      UPDATE public.rooms SET phase = 'impact', current_turn_user_id = (
        SELECT user_id FROM public.room_members WHERE room_id = v_room.id AND seat = 1
      ), updated_at = now() WHERE id = v_room.id;
    ELSE
      UPDATE public.rooms SET current_turn_user_id = v_opponent, updated_at = now() WHERE id = v_room.id;
    END IF;
  ELSE
    SELECT count(*) INTO v_count FROM public.team_selections
      WHERE room_id = v_room.id AND selection_type = 'impact';
    IF v_count = 2 THEN
      UPDATE public.rooms SET phase = 'completed', status = 'completed', current_turn_user_id = NULL,
        updated_at = now() WHERE id = v_room.id;
    ELSE
      UPDATE public.rooms SET current_turn_user_id = v_opponent, updated_at = now() WHERE id = v_room.id;
    END IF;
  END IF;
  RETURN jsonb_build_object('selected', true, 'selection_type', v_kind, 'pick_number', v_pick_number);
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'That player has already been selected, or this pick slot is occupied';
END;
$function$;

CREATE FUNCTION public.undo_latest_draft_pick()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_room public.rooms%ROWTYPE;
  v_last public.team_selections%ROWTYPE;
  v_regular_count integer;
  v_impact_count integer;
  v_seat_one uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Please sign in first'; END IF;
  SELECT r.* INTO v_room FROM public.rooms AS r
    JOIN public.room_members AS rm ON rm.room_id = r.id
    WHERE rm.user_id = v_user AND r.status IN ('drafting', 'completed') FOR UPDATE OF r;
  IF NOT FOUND THEN RAISE EXCEPTION 'No active draft found'; END IF;
  SELECT * INTO v_last FROM public.team_selections WHERE room_id = v_room.id
    ORDER BY pick_order DESC LIMIT 1;
  IF NOT FOUND OR v_last.user_id <> v_user THEN
    RAISE EXCEPTION 'You can undo only your latest pick, before your opponent picks';
  END IF;
  DELETE FROM public.team_selections WHERE id = v_last.id;
  SELECT count(*) INTO v_regular_count FROM public.team_selections
    WHERE room_id = v_room.id AND selection_type = 'regular';
  SELECT count(*) INTO v_impact_count FROM public.team_selections
    WHERE room_id = v_room.id AND selection_type = 'impact';
  SELECT user_id INTO v_seat_one FROM public.room_members WHERE room_id = v_room.id AND seat = 1;
  IF v_regular_count < 22 THEN
    UPDATE public.rooms SET status = 'drafting', phase = 'regular', current_turn_user_id = v_user,
      updated_at = now() WHERE id = v_room.id;
  ELSE
    UPDATE public.rooms SET status = 'drafting', phase = 'impact', current_turn_user_id = v_user,
      updated_at = now() WHERE id = v_room.id;
  END IF;
  RETURN jsonb_build_object('undone', true, 'selection_type', v_last.selection_type,
    'regular_picks_remaining', 22 - v_regular_count, 'impact_picks_made', v_impact_count);
END;
$function$;

REVOKE ALL ON FUNCTION public.create_draft_room(text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.join_draft_room(text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.resolve_draft_toss(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.select_draft_player(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.undo_latest_draft_pick() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_draft_room(text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.join_draft_room(text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.resolve_draft_toss(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.select_draft_player(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.undo_latest_draft_pick() TO authenticated, service_role;

CREATE PUBLICATION supabase_realtime FOR TABLE public.rooms, public.room_members, public.team_selections;

COMMIT;
