-- Verified player eligibility facts and server-side IPL squad rules.
-- The imported columns remain NULL until each fact has a recorded source.
-- This migration intentionally does not guess or backfill player metadata.

BEGIN;

DO $preflight$
DECLARE
  v_missing text[] := ARRAY[]::text[];
BEGIN
  IF pg_catalog.to_regclass('public.players') IS NULL THEN v_missing := pg_catalog.array_append(v_missing, 'public.players'); END IF;
  IF pg_catalog.to_regclass('public.team_selections') IS NULL THEN v_missing := pg_catalog.array_append(v_missing, 'public.team_selections'); END IF;
  IF pg_catalog.to_regprocedure('public.select_draft_player_with_position_in_room(uuid,uuid,smallint,text)') IS NULL THEN
    v_missing := pg_catalog.array_append(v_missing, 'RPC public.select_draft_player_with_position_in_room(uuid,uuid,smallint,text)');
  END IF;
  IF pg_catalog.cardinality(v_missing) > 0 THEN
    RAISE EXCEPTION 'Eligibility migration preflight failed; apply the room migration first or restore expected objects: %', pg_catalog.array_to_string(v_missing, ', ');
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_attribute
       WHERE attrelid = 'public.team_selections'::regclass
         AND attname = 'batting_position' AND atttypid = 'smallint'::regtype
         AND attnum > 0 AND NOT attisdropped
     ) THEN
    RAISE EXCEPTION 'Eligibility migration preflight failed; team_selections.batting_position smallint is missing. Apply 20261228053200 first.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.players'::regclass
      AND attname = ANY (ARRAY['nationality','ipl_appearances','is_overseas','is_wicketkeeper','eligibility_sources','eligibility_confidence','eligibility_verified_at'])
      AND attnum > 0 AND NOT attisdropped
  ) OR EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.players'::regclass
      AND conname IN ('players_ipl_appearances_nonnegative_check','players_eligibility_metadata_complete_check')
  ) THEN
    RAISE EXCEPTION 'Eligibility migration preflight failed; player eligibility objects already exist. Inspect possible partial or manual application before retrying.';
  END IF;
END;
$preflight$;

ALTER TABLE public.players
  ADD COLUMN nationality text,
  ADD COLUMN ipl_appearances integer,
  ADD COLUMN is_overseas boolean,
  ADD COLUMN is_wicketkeeper boolean,
  ADD COLUMN eligibility_sources jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN eligibility_confidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN eligibility_verified_at timestamptz;

ALTER TABLE public.players
  ADD CONSTRAINT players_ipl_appearances_nonnegative_check
    CHECK (ipl_appearances IS NULL OR ipl_appearances >= 0),
  ADD CONSTRAINT players_eligibility_metadata_complete_check
    CHECK (
      (
        nationality IS NULL
        AND ipl_appearances IS NULL
        AND is_overseas IS NULL
        AND is_wicketkeeper IS NULL
        AND eligibility_sources = '{}'::jsonb
        AND eligibility_confidence = '{}'::jsonb
        AND eligibility_verified_at IS NULL
      )
      OR
      (
        NULLIF(pg_catalog.btrim(nationality), '') IS NOT NULL
        AND ipl_appearances IS NOT NULL
        AND is_overseas IS NOT NULL
        AND is_wicketkeeper IS NOT NULL
        AND eligibility_verified_at IS NOT NULL
        AND pg_catalog.jsonb_typeof(eligibility_sources) = 'object'
        AND pg_catalog.jsonb_typeof(eligibility_confidence) = 'object'
        AND NULLIF(pg_catalog.btrim(eligibility_sources->>'nationality'), '') IS NOT NULL
        AND NULLIF(pg_catalog.btrim(eligibility_sources->>'ipl_appearances'), '') IS NOT NULL
        AND NULLIF(pg_catalog.btrim(eligibility_sources->>'is_overseas'), '') IS NOT NULL
        AND NULLIF(pg_catalog.btrim(eligibility_sources->>'is_wicketkeeper'), '') IS NOT NULL
        AND COALESCE(eligibility_confidence->>'nationality', '') IN ('high', 'medium', 'low')
        AND COALESCE(eligibility_confidence->>'ipl_appearances', '') IN ('high', 'medium', 'low')
        AND COALESCE(eligibility_confidence->>'is_overseas', '') IN ('high', 'medium', 'low')
        AND COALESCE(eligibility_confidence->>'is_wicketkeeper', '') IN ('high', 'medium', 'low')
      )
    );

CREATE OR REPLACE FUNCTION public.enforce_verified_player_eligibility()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_player public.players%ROWTYPE;
  v_overseas_count integer;
  v_wicketkeeper_count integer;
BEGIN
  SELECT p.* INTO v_player
  FROM public.players AS p
  WHERE p.id = NEW.player_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player not found';
  END IF;

  IF v_player.nationality IS NULL
     OR v_player.ipl_appearances IS NULL
     OR v_player.is_overseas IS NULL
     OR v_player.is_wicketkeeper IS NULL
     OR v_player.eligibility_verified_at IS NULL
     OR pg_catalog.jsonb_typeof(v_player.eligibility_sources) IS DISTINCT FROM 'object'
     OR NULLIF(pg_catalog.btrim(v_player.eligibility_sources->>'nationality'), '') IS NULL
     OR NULLIF(pg_catalog.btrim(v_player.eligibility_sources->>'ipl_appearances'), '') IS NULL
     OR NULLIF(pg_catalog.btrim(v_player.eligibility_sources->>'is_overseas'), '') IS NULL
     OR NULLIF(pg_catalog.btrim(v_player.eligibility_sources->>'is_wicketkeeper'), '') IS NULL
     OR COALESCE(v_player.eligibility_confidence->>'nationality', '') NOT IN ('high', 'medium', 'low')
     OR COALESCE(v_player.eligibility_confidence->>'ipl_appearances', '') NOT IN ('high', 'medium', 'low')
     OR COALESCE(v_player.eligibility_confidence->>'is_overseas', '') NOT IN ('high', 'medium', 'low')
     OR COALESCE(v_player.eligibility_confidence->>'is_wicketkeeper', '') NOT IN ('high', 'medium', 'low') THEN
    RAISE EXCEPTION 'Player eligibility data is not verified yet';
  END IF;
  IF v_player.ipl_appearances < 15 THEN
    RAISE EXCEPTION 'Player needs at least 15 IPL appearances';
  END IF;

  SELECT count(*)::integer INTO v_overseas_count
  FROM public.team_selections AS s
  JOIN public.players AS p ON p.id = s.player_id
  WHERE s.room_id = NEW.room_id
    AND s.user_id = NEW.user_id
    AND p.is_overseas IS TRUE;
  IF v_player.is_overseas THEN
    v_overseas_count := v_overseas_count + 1;
  END IF;
  IF v_overseas_count > 4 THEN
    RAISE EXCEPTION 'A team can select at most four overseas players, including the Impact Player';
  END IF;

  IF NEW.selection_type = 'regular' AND NEW.pick_number = 11 AND NOT v_player.is_wicketkeeper THEN
    SELECT count(*)::integer INTO v_wicketkeeper_count
    FROM public.team_selections AS s
    JOIN public.players AS p ON p.id = s.player_id
    WHERE s.room_id = NEW.room_id
      AND s.user_id = NEW.user_id
      AND s.selection_type = 'regular'
      AND p.is_wicketkeeper IS TRUE;
    IF v_wicketkeeper_count = 0 THEN
      RAISE EXCEPTION 'Your regular XI must include at least one wicketkeeper';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.enforce_verified_player_eligibility() OWNER TO postgres;
REVOKE ALL PRIVILEGES ON FUNCTION public.enforce_verified_player_eligibility()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER team_selections_verified_eligibility_before_insert
BEFORE INSERT ON public.team_selections
FOR EACH ROW
EXECUTE FUNCTION public.enforce_verified_player_eligibility();

COMMIT;
