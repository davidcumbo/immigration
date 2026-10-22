import { t } from './runtime';

/**
 * Server error messages in the reader's language, without changing the Worker or the database —
 * the approach HIMMIH Ads uses (src/ads/i18n/serverErrors.ts).
 *
 * The Worker shows the user only two kinds of message (worker/business/api.ts): the text a
 * Business SQL function raised as `raise exception 'business: …'` (prefix stripped, first letter
 * capitalised) and a short fixed set of its own. Both are stable English sentences, matched here
 * by text to a dictionary key (`server.<slug>`).
 *
 * src/business/i18n/serverErrors.test.ts reads every `raise exception 'business: …'` in
 * supabase/migrations and every message in worker/business, and fails if one is missing here.
 * A message this catalogue does not know (a newer server) is shown as the server wrote it.
 */
export const SERVER_MESSAGES: readonly string[] = [
  // ── SQL (supabase/migrations, `raise exception 'business: …'`) ──
  'HIMMIH Business is not open yet',
  'a verification request is already under review',
  'an organization must keep at least one owner',
  'an organization with this tax ID is already on HIMMIH Business; ask its administrators to invite you',
  'authentication required',
  'choose a company size',
  'choose a country',
  'choose an organization type',
  'choose one of your own active HIMMIH pages',
  'complete two-factor verification on HIMMIH first',
  'enter a valid email address',
  'enter a valid tax ID for the selected country',
  'give a reason of 3 to 500 characters',
  'invalid handoff request',
  'invalid role',
  'invalid status',
  'not found',
  'only an owner can change owners and administrators',
  'only an owner can invite administrators',
  'the city must be 120 characters or fewer',
  'the description must be 2000 characters or fewer',
  'the industry must be 80 characters or fewer',
  'the legal name must be 2 to 200 characters',
  'the legal name of a verified organization can only be changed by HIMMIH support',
  'the note must be 2000 characters or fewer',
  'the organization name must be 2 to 120 characters',
  'the registration number must be 80 characters or fewer',
  'the value must keep its type',
  'the website must be an https:// address',
  'this account cannot use HIMMIH Business',
  'this invitation has expired',
  'this organization has reached its member limit',
  'this organization is already verified',
  'this organization is closed',
  'this organization is not accepting new members',
  'this organization is suspended',
  'too many invitations, try again later',
  'too many sign-in attempts, try again shortly',
  'transfer ownership before leaving',
  'you cannot change your own role',
  'you have reached the limit of organizations',
  'your role in this organization does not allow this action',
  // ── HIMMIH Talent (20261004210000_himmih_business_talent.sql) ──
  'HIMMIH Talent is not open yet',
  'a job can stay open for at most one year',
  'check the salary range, currency and period',
  'choose a date in the next 180 days',
  'choose an employment type',
  'choose how the interview happens',
  'choose where the work happens',
  'invalid stage',
  'jobs cannot contain links or e-mail addresses; candidates apply through HIMMIH',
  'notes must be 1 to 4000 characters',
  'the closing date has passed; change it before publishing',
  'the cover letter must be 5000 characters or fewer',
  'the details must be 500 characters or fewer',
  'the duration must be 10 to 480 minutes',
  'the job description must be 30 to 10000 characters',
  'the job title must be 3 to 120 characters',
  'this account cannot apply to jobs',
  'this application is already closed',
  'this job cannot change to that status',
  'this job is no longer accepting applications',
  'this organization has reached its limit of jobs',
  'upload your CV again',
  'verify your organization before publishing jobs',
  'you cannot apply to a job of your own organization',
  'you have already applied to this job',
  'you have sent many applications today; try again tomorrow',
  // ── Professional Profile (20261004230000_himmih_business_talent_profile.sql) ──
  'choose countries from the list',
  'create your Professional Profile before applying',
  'some profile information is not valid',
  'some profile text is too long',
  'the LinkedIn address must be an https://linkedin.com link',
  'the credential link must be an https:// address',
  'this account cannot use HIMMIH Talent',
  'this profile is too large',
  'this section has too many entries',
  'upload the photo again',
  'your profile changed in another window; reload to continue',
  // ── HIMMIH Ads integration and Partners V1 (20261005200000_himmih_business_ads_partners.sql) ──
  'HIMMIH Ads is not connected to Business yet',
  'HIMMIH Partners is not open yet',
  'check the price and currency',
  'choose a category',
  'choose a commercial model',
  'choose a partner type',
  'choose an expiry date in the next two years',
  'offers open once HIMMIH approves your partnership',
  'only the organization owner or the account owner can unlink it',
  'some of the information is not valid',
  'the description must be 10 to 500 characters',
  'the link must be an https:// address',
  'the member discount must be 60 characters or fewer',
  'the note must be 1000 characters or fewer',
  'the offer name must be 3 to 120 characters',
  'the service name must be 2 to 120 characters',
  'this advertiser account already belongs to another organization',
  'this advertiser account is closed',
  'this offer cannot change to that status',
  'this organization has reached its limit of offers',
  'this partnership is already reviewed; contact HIMMIH to change it',
  'upload the image again',
  'verify your organization before applying to HIMMIH Partners',
  // ── Talents (20261005210000_himmih_business_talent_discovery.sql) ──
  'verify your organization to search for talent',
  // ── HIMMIH BUY (20261008120000_himmih_business_market.sql) ──
  'HIMMIH BUY is not open yet',
  'the product name must be 3 to 150 characters',
  'the product description must be 10 to 5000 characters',
  'choose the condition of the product',
  'the brand must be 60 characters or fewer',
  'the city must be 80 characters or fewer',
  'check the stock quantity',
  'say where the product is',
  'check the shipping destinations',
  'choose at least one way to deliver the product',
  'an archived product cannot be edited',
  'this organization has reached its limit of products',
  'the organization needs an owner to sell',
  'this product cannot change to that status',
  'verify your organization before publishing products',
  'add a photo before publishing',
  'add stock before publishing',
  'the tracking code must be 80 characters or fewer',
  'this order cannot change to that status',
  'the wallet of the organization owner cannot cover this refund',
  'the stock changed in the meantime; reload the product',
  // ── Worker (worker/business/api.ts) ──
  'Choose a JPEG, PNG or WebP image of 5 MB or less.',
  'Choose a JPEG, PNG or WebP image of 15 MB or less.',
  'This image could not be optimized. Send a smaller JPEG or PNG.',
  'Expected JSON.',
  'HIMMIH Business is not configured yet.',
  'Invalid request.',
  'Request origin not allowed.',
  'Request too large.',
  'Security check failed. Reload the page and try again.',
  'Server error.',
  'Sign in to HIMMIH first.',
  'Some of the information is not valid.',
  'The request could not be completed. Try again.',
  'This sign-in link has expired. Start again from HIMMIH.',
  'This was already done.',
  'Too many requests. Please wait a moment and try again.',
  'You do not have access to this.',
  'Your session has expired. Sign in again.',
  // Verification review, creation location and policies (20261005260000).
  'share your current location to create an organization',
  'the location is out of date; share it again',
  'enter the company registration number',
  'enter the website of the organization',
  'choose a whole number from 1 to 50',
  // Job: international mobility and requirements (20261005300000).
  'check the international mobility and requirements',
  'choose at most 60 countries of origin',
  'the minimum experience must be 0 to 40 years',
  'list at most 5 languages',
  'check the languages',
  'list at most 8 main skills',
  'each skill must be 1 to 40 characters',
  // ── Immitrip for Business relocation cases (20261022110000_himmih_business_relocation.sql) ──
  'Immitrip for Business relocation is not open yet',
  'the name and the role cannot contain links or e-mail addresses',
  'choose the destination country',
  'check the budget',
  'check the budget currency',
  'this case is closed',
  'choose a stage',
  'choose a status',
  'the assignee must be a member of the organization',
  'the note must be 1 to 2000 characters',
  'enter a HIMMIH username',
  'this case is already linked to a HIMMIH account',
  'no HIMMIH account with that username',
  'this invitation is no longer open',
];

export function serverKey(source: string): string {
  const slug = source.replace(/\.$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return `server.${slug}`;
}

const MATCHERS = new Map(SERVER_MESSAGES.map((source) => [source.replace(/\.$/, '').toLowerCase(), serverKey(source)]));

/** The server's message in the active language, or unchanged when this catalogue does not know it. */
export function translateServerError(message: string): string {
  const text = message.trim();
  const key = MATCHERS.get(text.replace(/\.$/, '').toLowerCase());
  if (!key) return text;
  const translated = t(key);
  return translated === key ? text : translated;
}
