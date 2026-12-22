-- C4: a new billable service requires the verified specialist badge.
-- Editing an existing service stays available. Companions gate stays.

do $patch$
declare
  v_def text;
  v_sig regprocedure := 'public.service_save(jsonb, uuid)'::regprocedure;
  v_needle text := $n$
    if v_business is null then
      perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
    end if;
$n$;
  v_insert text := $i$
    if v_business is null then
      perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
    end if;
    -- Create only: a paid offering needs the verified badge, not only an open page.
    if not exists (
      select 1 from public.business_profiles b
       where b.id = v_business and b.is_verified is true
    ) then
      perform public.booking_refuse(403, 'service_badge_required',
        'Verify your specialist badge before creating a service.');
    end if;
$i$;
begin
  if v_sig is null then
    raise exception 'service_save not found';
  end if;
  v_def := pg_get_functiondef(v_sig);
  if position('service_badge_required' in v_def) > 0 then
    raise notice 'service_save already gates the verified badge';
    return;
  end if;
  if position(v_needle in v_def) = 0 then
    raise exception 'service_save: create-branch needle not found — refuse to patch blindly';
  end if;
  v_def := replace(v_def, v_needle, v_insert);
  execute v_def;
end
$patch$;
