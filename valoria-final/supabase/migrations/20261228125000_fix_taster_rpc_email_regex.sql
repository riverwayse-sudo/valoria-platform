-- Correct the email-domain separator in the two currently effective
-- Taster RPC definitions without rewriting their business logic.
--
-- The deployed definitions contain two backslashes before the dot inside a
-- standard SQL string literal. Under PostgreSQL standard_conforming_strings,
-- that reaches the regex engine as a literal backslash followed by a wildcard,
-- not as a literal domain separator. Replace only that exact pattern with
-- the regex character class [.] and preserve the rest of each function body,
-- SECURITY mode, search_path, argument signature and grants.
DO $migration$
DECLARE
  v_signature regprocedure;
  v_definition text;
  v_bad_pattern text := E'\\\\.';
  v_good_pattern text := '[.]';
  v_occurrences integer;
  v_signatures regprocedure[] := ARRAY[
    'public.begin_valu_taster_signup(uuid,text,text,text,text,text,text,text,boolean,boolean,text,text,text)'::regprocedure,
    'public.submit_taster_with_identity_candidate(uuid,text,text,text,text,jsonb,jsonb,text,text,text,uuid)'::regprocedure
  ];
BEGIN
  FOREACH v_signature IN ARRAY v_signatures LOOP
    v_definition := pg_catalog.pg_get_functiondef(v_signature);

    v_occurrences :=
      (pg_catalog.length(v_definition)
       - pg_catalog.length(pg_catalog.replace(v_definition, v_bad_pattern, '')))
      / pg_catalog.length(v_bad_pattern);

    IF v_occurrences <> 1 THEN
      RAISE EXCEPTION
        'Expected exactly one legacy email separator pattern in %, found %',
        v_signature, v_occurrences;
    END IF;

    v_definition := pg_catalog.replace(v_definition, v_bad_pattern, v_good_pattern);

    IF pg_catalog.position(v_bad_pattern IN v_definition) > 0
       OR pg_catalog.position(v_good_pattern IN v_definition) = 0 THEN
      RAISE EXCEPTION 'Email validation correction could not be verified for %', v_signature;
    END IF;

    EXECUTE v_definition;
  END LOOP;
END;
$migration$;

COMMENT ON FUNCTION public.begin_valu_taster_signup(uuid,text,text,text,text,text,text,text,boolean,boolean,text,text,text)
  IS 'Atomically creates or resumes a Taster registration; validates email domain separators using a literal-dot regex character class.';

COMMENT ON FUNCTION public.submit_taster_with_identity_candidate(uuid,text,text,text,text,jsonb,jsonb,text,text,text,uuid)
  IS 'Atomically persists a completed Taster snapshot and identity candidate; validates email domain separators using a literal-dot regex character class.';
