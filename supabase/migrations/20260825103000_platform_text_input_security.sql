-- Platform-wide backend validation for user-controlled text and links.
-- PostgREST is directly reachable, so client maxLength attributes are not a security boundary.

CREATE OR REPLACE FUNCTION public.enforce_platform_text_safety()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
DECLARE
  i integer;
  column_name text;
  max_chars integer;
  value text;
  old_value text;
  without_allowed_whitespace text;
  is_url_column boolean;
BEGIN
  IF TG_NARGS = 0 THEN
    RETURN NEW;
  END IF;

  i := 0;
  WHILE i < TG_NARGS LOOP
    column_name := TG_ARGV[i];
    max_chars := TG_ARGV[i + 1]::integer;
    value := to_jsonb(NEW) ->> column_name;

    IF TG_OP = 'UPDATE' THEN
      old_value := to_jsonb(OLD) ->> column_name;
      IF value IS NOT DISTINCT FROM old_value THEN
        i := i + 2;
        CONTINUE;
      END IF;
    END IF;

    IF value IS NOT NULL THEN
      IF char_length(value) > max_chars THEN
        RAISE EXCEPTION 'Text value exceeds the allowed limit'
          USING ERRCODE = '22001';
      END IF;

      without_allowed_whitespace := replace(replace(replace(value, E'\n', ''), E'\r', ''), E'\t', '');
      IF without_allowed_whitespace ~ '[[:cntrl:]]'
         OR value ~ U&'[\061C\200E\200F\202A-\202E\2066-\2069]' THEN
        RAISE EXCEPTION 'Text contains disallowed control characters'
          USING ERRCODE = '22023';
      END IF;

      is_url_column := column_name ~* '(url|link|website)$';
      IF is_url_column AND btrim(value) <> '' THEN
        IF NOT (
          value ~* '^https?://'
          OR (left(value, 1) = '/' AND left(value, 2) <> '//')
        ) OR value ~* '^https?://[^/?#]*@' THEN
          RAISE EXCEPTION 'URL uses a disallowed or ambiguous format'
            USING ERRCODE = '22023';
        END IF;
      END IF;
    END IF;

    i := i + 2;
  END LOOP;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.enforce_platform_text_safety() FROM PUBLIC, anon, authenticated;

DO $block$
DECLARE
  target record;
BEGIN
  FOR target IN
    SELECT
      c.table_schema,
      c.table_name,
      string_agg(
        format(
          '%L, %L',
          c.column_name,
          CASE
            WHEN c.column_name ~* '(url|link|website)$' THEN 4096
            WHEN c.column_name ~* '(^|_)(email)$' THEN 320
            WHEN c.column_name ~* '(^|_)(phone|telephone|whatsapp)$' THEN 64
            WHEN c.column_name ~* '(^|_)(status|type|role|code|currency|language|country_code)$' THEN 100
            WHEN c.column_name ~* '(^|_)(name|title|subject|city|country|profession|handle|slug)$' THEN 500
            WHEN c.column_name ~* '(^|_)(message|comment|text|body)$' THEN 6000
            WHEN c.column_name ~* '(^|_)(content)$' THEN 50000
            WHEN c.column_name ~* '(^|_)(description|feedback|notes|reason|instructions|prompt|bio|requirements)$' THEN 20000
            ELSE 2000
          END
        ),
        ', ' ORDER BY c.ordinal_position
      ) AS trigger_args
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema
     AND t.table_name = c.table_name
     AND t.table_type = 'BASE TABLE'
    WHERE c.table_schema = 'public'
      AND c.data_type IN ('text', 'character varying', 'character')
    GROUP BY c.table_schema, c.table_name
  LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS enforce_platform_text_safety_trigger ON %I.%I',
      target.table_schema,
      target.table_name
    );
    EXECUTE format(
      'CREATE TRIGGER enforce_platform_text_safety_trigger BEFORE INSERT OR UPDATE ON %I.%I FOR EACH ROW EXECUTE FUNCTION public.enforce_platform_text_safety(%s)',
      target.table_schema,
      target.table_name,
      target.trigger_args
    );
  END LOOP;
END;
$block$;

-- Numeric values submitted with reviews are bounded independently of text.
ALTER TABLE public.reviews
  DROP CONSTRAINT IF EXISTS reviews_rating_security_check;
ALTER TABLE public.reviews
  ADD CONSTRAINT reviews_rating_security_check
  CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)) NOT VALID;

-- JSON chat history bypasses column-type text triggers, so cap its serialized size.
ALTER TABLE public.journey_ai_outputs
  DROP CONSTRAINT IF EXISTS journey_ai_outputs_chat_size_check;
ALTER TABLE public.journey_ai_outputs
  ADD CONSTRAINT journey_ai_outputs_chat_size_check
  CHECK (
    octet_length(coalesce(discovery_chat_messages, '[]'::jsonb)::text) <= 524288
    AND octet_length(coalesce(interview_chat_messages, '[]'::jsonb)::text) <= 524288
  ) NOT VALID;

COMMENT ON FUNCTION public.enforce_platform_text_safety() IS
  'Backend boundary for all current public text columns: length, control/bidi characters, and URL scheme validation.';

NOTIFY pgrst, 'reload schema';
