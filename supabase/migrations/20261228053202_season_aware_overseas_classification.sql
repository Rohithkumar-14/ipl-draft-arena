-- Record optional latest IPL season metadata and required classification provenance.
-- Eligibility classification follows the Arena nationality policy; season evidence
-- is historical metadata and is not a draft eligibility requirement.

BEGIN;

DO $preflight$
DECLARE
  v_missing text[] := ARRAY[]::text[];
BEGIN
  IF pg_catalog.to_regclass('public.players') IS NULL THEN v_missing := pg_catalog.array_append(v_missing, 'public.players'); END IF;
  IF pg_catalog.to_regprocedure('public.enforce_verified_player_eligibility()') IS NULL THEN
    v_missing := pg_catalog.array_append(v_missing, 'trigger function public.enforce_verified_player_eligibility()');
  END IF;
  IF pg_catalog.cardinality(v_missing) > 0 THEN
    RAISE EXCEPTION 'Season-aware classification preflight failed; apply 20261228053201 first or restore expected objects: %', pg_catalog.array_to_string(v_missing, ', ');
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_attribute
       WHERE attrelid = 'public.players'::regclass
         AND attname = 'eligibility_confidence' AND atttypid = 'jsonb'::regtype
         AND attnum > 0 AND NOT attisdropped
     ) OR NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_attribute
       WHERE attrelid = 'public.players'::regclass
         AND attname = 'eligibility_sources' AND atttypid = 'jsonb'::regtype
         AND attnum > 0 AND NOT attisdropped
     ) THEN
    RAISE EXCEPTION 'Season-aware classification preflight failed; eligibility jsonb columns are missing. Apply 20261228053201 first.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.players'::regclass
      AND attname = ANY (ARRAY['is_overseas_season','overseas_classification_status','overseas_classification_source_url','overseas_classification_evidence'])
      AND attnum > 0 AND NOT attisdropped
  ) OR EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.players'::regclass
      AND conname IN ('players_overseas_classification_status_check','players_nationality_overseas_policy_check','players_overseas_classification_complete_check')
  ) THEN
    RAISE EXCEPTION 'Season-aware classification preflight failed; classification objects already exist. Inspect possible partial or manual application before retrying.';
  END IF;
END;
$preflight$;

ALTER TABLE public.players
  ADD COLUMN is_overseas_season smallint,
  ADD COLUMN overseas_classification_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN overseas_classification_source_url text,
  ADD COLUMN overseas_classification_evidence text;

ALTER TABLE public.players
  ADD CONSTRAINT players_overseas_classification_status_check
    CHECK (overseas_classification_status IN ('pending', 'verified', 'conflict')),
  ADD CONSTRAINT players_nationality_overseas_policy_check
    CHECK (
      (nationality IS NULL AND is_overseas IS NULL)
      OR
      (
        nationality IS NOT NULL
        AND is_overseas IS NOT NULL
        AND pg_catalog.lower(pg_catalog.btrim(nationality)) IN (
          'india', 'united states of america', 'west indies', 'england', 'australia',
          'south africa', 'new zealand', 'sri lanka', 'bangladesh', 'afghanistan',
          'ireland', 'netherlands', 'pakistan', 'zimbabwe', 'namibia', 'nepal',
          'united arab emirates'
        )
        AND ((pg_catalog.lower(pg_catalog.btrim(nationality)) = 'india') = (is_overseas IS FALSE))
      )
    ),
  ADD CONSTRAINT players_overseas_classification_complete_check
    CHECK (
      (
        overseas_classification_status = 'verified'
        AND is_overseas IS NOT NULL
        AND overseas_classification_source_url IS NOT NULL
        AND overseas_classification_source_url ~* '^https://[^[:space:]]+$'
        AND pg_catalog.strpos(pg_catalog.split_part(overseas_classification_source_url, '/', 3), '@') = 0
        AND pg_catalog.strpos(overseas_classification_source_url, '?') = 0
        AND pg_catalog.strpos(overseas_classification_source_url, '#') = 0
        AND overseas_classification_evidence IS NOT NULL
        AND NULLIF(pg_catalog.btrim(overseas_classification_evidence), '') IS NOT NULL
        AND eligibility_sources->>'is_overseas' = overseas_classification_source_url
        AND (
          (is_overseas_season IS NULL
            AND NULLIF(pg_catalog.btrim(eligibility_sources->>'is_overseas_season'), '') IS NULL)
          OR
          (is_overseas_season IS NOT NULL
            AND is_overseas_season BETWEEN 2008 AND 2100
            AND NULLIF(pg_catalog.btrim(eligibility_sources->>'is_overseas_season'), '') IS NOT NULL)
        )
      )
      OR
      (
        overseas_classification_status <> 'verified'
        AND is_overseas IS NULL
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
     OR v_player.overseas_classification_status IS DISTINCT FROM 'verified'
     OR v_player.overseas_classification_source_url IS NULL
     OR v_player.overseas_classification_evidence IS NULL
     OR v_player.is_wicketkeeper IS NULL
     OR v_player.eligibility_verified_at IS NULL
     OR pg_catalog.jsonb_typeof(v_player.eligibility_sources) IS DISTINCT FROM 'object'
     OR NULLIF(pg_catalog.btrim(v_player.eligibility_sources->>'nationality'), '') IS NULL
     OR NULLIF(pg_catalog.btrim(v_player.eligibility_sources->>'ipl_appearances'), '') IS NULL
     OR NULLIF(pg_catalog.btrim(v_player.eligibility_sources->>'is_overseas'), '') IS NULL
     OR NULLIF(pg_catalog.btrim(v_player.eligibility_sources->>'is_wicketkeeper'), '') IS NULL THEN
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

COMMIT;
