/**
 * Link-preview fetchers: these render the card when a member shares an immitrip.com link in a
 * chat app. Matched (lower-cased) against the User-Agent by two Cloudflare tools:
 *
 *   - scripts/cloudflare-bot-defense.mjs — rule 1 lets them past the custom deny rules;
 *   - cloudflare-pro-setup/ — lets them past Super Bot Fight Mode on GET/HEAD for non-API paths
 *     (several are not in Cloudflare's verified-bot directory, so SBFM would challenge them and
 *     the shared link would show "Just a moment..." instead of a preview).
 *
 * One list, imported by both, so the two layers cannot drift apart.
 *
 * @type {readonly string[]}
 */
export const LINK_PREVIEW = [
  'facebookexternalhit', 'facebot', 'twitterbot', 'linkedinbot', 'slackbot', 'telegrambot',
  'whatsapp', 'discordbot', 'pinterest', 'redditbot', 'skypeuripreview', 'vkshare',
  'embedly', 'iframely',
];
