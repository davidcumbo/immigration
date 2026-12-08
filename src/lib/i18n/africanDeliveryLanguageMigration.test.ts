import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const MIGRATION = readFileSync(
  'supabase/migrations/20261208140000_african_locale_delivery_language.sql',
  'utf8',
);
const AMHARIC = readFileSync(
  'supabase/migrations/20261208150000_amharic_delivery_language.sql',
  'utf8',
);

describe('african locale delivery language migration', () => {
  it('widens preferred_language and defines the delivery map', () => {
    expect(MIGRATION).toContain("alter column preferred_language type varchar(16)");
    expect(MIGRATION).toContain('create or replace function public.platform_delivery_language');
    expect(MIGRATION).toContain("when 'ln' then 'fr'");
    expect(MIGRATION).toContain("when 'umb' then 'pt'");
    expect(MIGRATION).toContain("when 'zu' then 'en'");
    expect(MIGRATION).toContain('create or replace function public.notifications_localize');
    expect(MIGRATION).toContain('create or replace function public.panfilo_account_language');
    expect(MIGRATION).toContain('platform_delivery_language(p_lang)');
    expect(MIGRATION).toContain("public.panfilo_notifications_write(text[], uuid[], uuid[])");
    expect(MIGRATION).toContain("public.booking_notifications_write(uuid[], text[])");
    expect(MIGRATION).toContain('specialist_verification_notify');
    expect(MIGRATION).toContain('mentoring_provider_health_record');
  });

  it('maps Amharic (am) onto English delivery after the base African map', () => {
    expect(AMHARIC).toContain('create or replace function public.platform_delivery_language');
    expect(AMHARIC).toContain("when 'am' then 'en'");
  });
});

