-- Keep Settings › muted categories aligned for browser OS alerts and native
-- push: community must include dating (solo traveler) and short(s) engagement.

create or replace function public.notification_category(p_type text)
returns text
language sql
immutable
parallel safe
as $$
  select case
    when p_type ~ '(journey|document|panfilo|relocation|talent|application)' then 'journey'
    when p_type ~ '(booking|appointment|reminder|scheduling|session|mentoring)' then 'bookings'
    when p_type ~ '(community|help|group|event|companion|follow|message|story|comment|mention|like|stamp|suggestion|dating|short)' then 'community'
    when p_type ~ '(business|moderation|verification|market|invitation|service|menu|accommodation|order|review|ads)' then 'business'
    else 'other'
  end;
$$;

comment on function public.notification_category(text) is
  'The category of a notification type, by the words in it: journey, bookings, community, business or other. Coarse on purpose; the first match wins. Includes dating + short for muted-category parity with browser alerts.';

do $$
begin
  if public.notification_category('dating_solo_match') is distinct from 'community'
     or public.notification_category('short_like') is distinct from 'community'
     or public.notification_category('people_suggestion') is distinct from 'community' then
    raise exception 'notification_category: dating/short/suggestion must map to community';
  end if;
end $$;
