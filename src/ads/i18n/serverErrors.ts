import { formatMoney, formatNumber, policyFlagLabel } from '../format';
import { t } from './runtime';

/**
 * Server error messages in the reader's language, without changing the Worker or the database.
 *
 * The Worker shows the user only two kinds of message (worker/ads/api.ts `mapRpcError`): the text
 * an Ads SQL function raised as `raise exception 'ads: …'` (prefix stripped, first letter
 * capitalised) and a short fixed set of its own. Both are stable English sentences, so they are
 * matched here, by text, to a dictionary key (`server.<slug>`).
 *
 * src/ads/i18n/serverErrors.test.ts reads every `raise exception 'ads: …'` in supabase/migrations
 * and every message in worker/ads, and fails if one is missing here — so a new server message cannot
 * reach a reader untranslated without the build noticing. A message this catalogue does not know
 * (a newer server than this client) is shown as the server wrote it, rather than hidden.
 */

type Arg = 'money' | 'number' | 'flags';

/** The `%` values in a message, in order, and how to show them. Everything else has no `%`. */
const ARGS: Readonly<Record<string, readonly Arg[]>> = {
  'deposits must be between % and % cents': ['money', 'money'],
  'the maximum bid is below the minimum of % cents': ['money'],
  'this account has reached its limit of % running campaigns': ['number'],
  'this campaign breaks HIMMIH advertising policy (%)': ['flags'],
  'this content breaks HIMMIH advertising policy (%)': ['flags'],
};

/** Exactly as the SQL raises them (after `ads: `) and as the Worker writes them. */
export const SERVER_MESSAGES: readonly string[] = [
  // ── SQL (supabase/migrations, `raise exception 'ads: …'`) ──
  'HIMMIH Ads is not open yet',
  'settle the negative balance before resuming this campaign',
  'staff cannot move money on an account they belong to',
  'a deposit of an account you belong to must be handled by another administrator',
  'this bank claim already paid for something else',
  'this payment has no dispute on record',
  'this payment cannot be reversed (%)',
  'a reason is required',
  'a submitted campaign cannot be edited; withdraw it or duplicate it',
  'a verification request is already under review',
  'account name must be 2 to 120 characters',
  'ad account mismatch',
  'ad set account mismatch',
  'add at least one ad',
  'add funds to raise this budget',
  'adjustment exceeds available balance',
  'amount must be positive',
  'amount out of range',
  'an account must keep at least one owner',
  'an ad format does not fit one of the selected placements',
  'authentication required',
  'bid out of range',
  'budget out of range',
  'campaign budget not found',
  'campaign name is too long',
  'campaign required',
  'campaigns can run for at most 365 days',
  'change the budget in the draft instead',
  'check the legal name and registration number',
  'check the name, headline (60), text (300) and call to action',
  'choose a date range of up to one year',
  'choose a reason for the report',
  'choose an objective, budget and schedule before submitting',
  'choose at least one placement',
  'choose one of your own active HIMMIH pages',
  'complete two-factor verification on HIMMIH first',
  'deposits must be between % and % cents',
  'enter a valid email address',
  'enterprise verification needs an ads admin',
  'explain the decision to the advertiser',
  'explain the rejection to the advertiser',
  'frequency cap must be between 1 and 10 per day',
  'high-risk advertising needs a business-verified advertiser',
  'idempotency key reused with different parameters',
  'insufficient balance',
  'invalid advertiser type',
  'invalid appearance',
  'invalid billing event',
  'invalid budget',
  'invalid budget type',
  'invalid campaign draft',
  'invalid country',
  'invalid country in targeting',
  'invalid creative id',
  'invalid decision',
  'invalid direction',
  'invalid domain',
  'invalid events',
  'invalid handoff request',
  'invalid idempotency key',
  'invalid language in targeting',
  'invalid ledger entry type',
  'invalid level',
  'invalid number or date in campaign draft',
  'invalid objective',
  'invalid operation',
  'invalid placement mode',
  'invalid reversal kind',
  'invalid role',
  'invalid spend batch',
  'invalid status filter',
  'invalid targeting',
  'invalid targeting list',
  'invalid tier',
  'invalid verification level',
  'media belongs to another account',
  'media key outside the account prefix',
  'not found',
  'note is too long',
  'one of the selected placements has no ad in a format it can show',
  'one of the selected placements is no longer available',
  'one of the selected placements is not available',
  'only EUR accounts are supported',
  'only a campaign waiting for payment or review can be withdrawn',
  'only a running or approved campaign can be paused',
  'only an approved campaign can be ended',
  'only an owner can change owners and administrators',
  'only an owner can invite administrators',
  'query too long',
  'refund exceeds available balance',
  'release exceeds reserved funds',
  'remove rejected ads before submitting',
  'sign in required',
  'spend exceeds reserved funds',
  'staff permission required',
  'team members need a verified business advertiser account',
  'the advertiser is restricted or suspended',
  'the budget cannot be lower than what has already been spent',
  'the budget is below the daily minimum',
  'the destination must be a public https:// address',
  'the end date must be after the start date',
  'the maximum bid is below the minimum of % cents',
  'the report details are too long',
  'the start date is in the past',
  'the total budget is too large',
  'this account cannot use HIMMIH Ads',
  'this account has reached its creative limit',
  'this account has reached its limit of % running campaigns',
  'this account has reached its member limit',
  'this advertiser account cannot submit campaigns right now',
  'this advertiser account is closed',
  'this advertiser account is suspended',
  'this campaign breaks HIMMIH advertising policy (%)',
  'this campaign has already been submitted',
  'this campaign has ended',
  'this campaign is not paused',
  'this campaign is not waiting for review',
  'this campaign needs a senior reviewer to approve',
  'this campaign was changed in another window; reload to continue',
  'this content breaks HIMMIH advertising policy (%)',
  'this creative is used by a campaign under review or running; duplicate it to make changes',
  'this destination is not allowed on HIMMIH',
  'this invitation has expired',
  'this objective needs a verified business advertiser account',
  'this setting has a different type',
  'too many draft campaigns',
  'too many events',
  'too many reports today; try again tomorrow',
  'too many sign-in attempts, try again shortly',
  'too many unfinished payments; complete or wait for one to expire',
  'transfer ownership before leaving',
  'unknown context category',
  'unknown placement',
  'unknown setting',
  'unsupported targeting option',
  'up to 5 ads per campaign',
  'upload an image for this ad',
  'value out of range',
  'website must be an https:// address',
  'you cannot change your own role',
  'you have reached the limit of advertiser accounts',
  'your role on this account does not allow this action',
  // Bank-transfer deposits and the card seams (the Ads migration of the HandyPay work).
  'bank transfers are not available yet',
  'too many pending bank transfer requests',
  'bank transfer request already handled',
  'bank transfer request not found',
  'the received amount does not match the request',
  'a verified bank claim is required for this amount',
  'refund of a card-funded balance goes through the payments panel',
  'payment not found or already attached',
  'the video is larger than allowed',
  'the video is longer than allowed',
  'the poster must be an image uploaded to this account',
  'upload an image or a video for this ad',
  // Money boost / leads / pixel retarget (20261115020000)
  'promote post is switched off',
  'invalid name',
  'invalid email',
  'invalid phone',
  'invalid placement',
  'this ad is not collecting leads',
  'not available',
  'invalid engaged page id',
  // ── Worker (worker/ads) ──
  'Card payments are not configured yet.',
  'Card payment is not available for this account.',
  'Expected JSON.',
  'HIMMIH Ads is not configured yet.',
  'Invalid request.',
  'Invalid upload.',
  'Request origin not allowed.',
  'Security check failed. Reload the page and try again.',
  'Server error.',
  'Sign in to HIMMIH first.',
  'Some of the information is not valid.',
  'The payment could not be started. Try again.',
  'The request could not be completed. Try again.',
  'This sign-in link has expired. Start again from HIMMIH.',
  'This was already done.',
  'Too many requests. Please wait a moment and try again.',
  'You do not have access to this.',
  'Your session has expired. Sign in again.',
  'The image could not be prepared. Upload a smaller JPEG, PNG or WebP image.',
  'The image could not be read.',
  'The image is too large in pixels.',
  'Videos must be 30 MB or smaller.',
  'Videos must be 30 seconds or shorter.',
  'Use an MP4 video.',
  'Use a video between 9:16 and 16:9.',
  'The video could not be read.',
  'The video could not be read. Upload an MP4 (H.264) video.',
  'This video is not prepared for delivery (H.264/AAC, up to 720p and 30 fps). Choose it again in the Manager so it is prepared before upload.',
  'A thumbnail is required for every video ad.',
];

/** `server.<words_joined_by_underscores>` — stable, readable, and identical for the SQL "not found"
 *  and the Worker's "Not found.", which mean the same thing. */
export function serverKey(source: string): string {
  const slug = source.replace(/\.$/, '').toLowerCase().replace(/%/g, 'n').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return `server.${slug}`;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Matching is case-insensitive (the Worker capitalises the first letter) and ignores a final full
 *  stop; each `%` captures the value the database filled in. */
const MATCHERS = SERVER_MESSAGES.map((source) => {
  const body = source.replace(/\.$/, '');
  return { source: body, key: serverKey(source), pattern: new RegExp(`^${escape(body).replace(/%/g, '(.+?)')}\\.?$`, 'i') };
});

function formatArg(kind: Arg, value: string): string {
  if (kind === 'money') return /^\d+$/.test(value) ? formatMoney(Number(value)) : value;
  if (kind === 'number') return /^\d+$/.test(value) ? formatNumber(Number(value)) : value;
  return value.split(/,\s*/).map((code) => policyFlagLabel(code.trim())).join(', ');
}

/**
 * The server's message in the active language, or the message unchanged when it is not one this
 * catalogue knows. Values the database put in the sentence (amounts in cents, a limit, policy flag
 * codes) are re-formatted for the reader: cents become money, codes become words.
 */
export function translateServerError(message: string): string {
  const text = message.trim();
  for (const { source, key, pattern } of MATCHERS) {
    const match = pattern.exec(text);
    if (!match) continue;
    const kinds = ARGS[source] ?? [];
    const vars = Object.fromEntries(match.slice(1).map((value, i) => [String(i), formatArg(kinds[i] ?? 'number', value)]));
    const translated = t(key, vars);
    return translated === key ? text : translated;
  }
  return text;
}
