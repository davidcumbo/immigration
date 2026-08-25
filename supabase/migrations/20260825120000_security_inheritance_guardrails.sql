-- Security inheritance for every future public table and text column.
--
-- The previous migration protects all tables that existed when it ran. This event
-- trigger closes the lifecycle gap: CREATE TABLE enables RLS by default, while both
-- CREATE TABLE and ALTER TABLE (including ADD COLUMN) rebuild the central text trigger.

CREATE OR REPLACE FUNCTION public.platform_text_limit_for_column(column_name text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $function$
  SELECT CASE
    WHEN column_name ~* '(url|link|website)$' THEN 4096
    WHEN column_name ~* '(^|_)(email)$' THEN 320
    WHEN column_name ~* '(^|_)(phone|telephone|whatsapp)$' THEN 64
    WHEN column_name ~* '(^|_)(status|type|role|code|currency|language|country_code)$' THEN 100
    WHEN column_name ~* '(^|_)(name|title|subject|city|country|profession|handle|slug)$' THEN 500
    WHEN column_name ~* '(^|_)(message|comment|text|body)$' THEN 6000
    WHEN column_name ~* '(^|_)(content)$' THEN 50000
    WHEN column_name ~* '(^|_)(description|feedback|notes|reason|instructions|prompt|bio|requirements)$' THEN 20000
    ELSE 2000
  END;
$function$;

CREATE OR REPLACE FUNCTION public.configure_platform_table_security(
  target_table regclass,
  enable_rls_by_default boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  target_schema name;
  target_name name;
  target_kind "char";
  rls_enabled boolean;
  trigger_args text;
BEGIN
  SELECT n.nspname, c.relname, c.relkind, c.relrowsecurity
    INTO target_schema, target_name, target_kind, rls_enabled
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.oid = target_table;

  IF NOT FOUND OR target_schema <> 'public' OR target_kind NOT IN ('r', 'p') THEN
    RETURN;
  END IF;

  SELECT string_agg(
    format(
      '%L, %L',
      a.attname,
      public.platform_text_limit_for_column(a.attname)
    ),
    ', ' ORDER BY a.attnum
  )
  INTO trigger_args
  FROM pg_attribute a
  JOIN pg_type t ON t.oid = a.atttypid
  WHERE a.attrelid = target_table
    AND a.attnum > 0
    AND NOT a.attisdropped
    AND (
      a.atttypid IN ('pg_catalog.text'::regtype, 'pg_catalog.varchar'::regtype, 'pg_catalog.bpchar'::regtype)
      OR (
        t.typtype = 'd'
        AND t.typbasetype IN ('pg_catalog.text'::regtype, 'pg_catalog.varchar'::regtype, 'pg_catalog.bpchar'::regtype)
      )
    );

  EXECUTE format(
    'DROP TRIGGER IF EXISTS enforce_platform_text_safety_trigger ON %I.%I',
    target_schema,
    target_name
  );

  IF trigger_args IS NOT NULL THEN
    EXECUTE format(
      'CREATE TRIGGER enforce_platform_text_safety_trigger '
      'BEFORE INSERT OR UPDATE ON %I.%I FOR EACH ROW '
      'EXECUTE FUNCTION public.enforce_platform_text_safety(%s)',
      target_schema,
      target_name,
      trigger_args
    );
  END IF;

  -- Secure default for new API-visible tables. A migration must add explicit RLS
  -- policies before clients can use the table; absence of a policy fails closed.
  IF enable_rls_by_default AND NOT rls_enabled THEN
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', target_schema, target_name);
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.inherit_platform_table_security()
RETURNS event_trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  target_oid oid;
BEGIN
  FOR target_oid IN
    SELECT DISTINCT command.objid
    FROM pg_event_trigger_ddl_commands() command
    JOIN pg_class c ON c.oid = command.objid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE command.classid = 'pg_catalog.pg_class'::regclass
      AND NOT command.in_extension
      AND n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
  LOOP
    PERFORM public.configure_platform_table_security(
      target_oid::regclass,
      TG_TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
    );
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION public.platform_text_limit_for_column(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.configure_platform_table_security(regclass, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inherit_platform_table_security() FROM PUBLIC, anon, authenticated;

-- Refresh existing tables with the reusable function, but do not change their RLS
-- state. Their current policies remain untouched.
DO $block$
DECLARE
  target_oid oid;
BEGIN
  FOR target_oid IN
    SELECT c.oid
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
  LOOP
    PERFORM public.configure_platform_table_security(target_oid::regclass, false);
  END LOOP;
END;
$block$;

DROP EVENT TRIGGER IF EXISTS inherit_platform_table_security;
CREATE EVENT TRIGGER inherit_platform_table_security
ON ddl_command_end
WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO', 'ALTER TABLE')
EXECUTE FUNCTION public.inherit_platform_table_security();

COMMENT ON EVENT TRIGGER inherit_platform_table_security IS
  'Fail-closed RLS and text validation inheritance for future public tables and columns.';

COMMENT ON FUNCTION public.configure_platform_table_security(regclass, boolean) IS
  'Attaches the central text/link validator to a public table and optionally enables RLS.';

NOTIFY pgrst, 'reload schema';
