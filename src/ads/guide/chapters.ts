import { marker, step, target, type GuideChapter } from '../../guide/chapters';

/**
 * HIMMIH Ads' first-visit guide (ads.immitrip.com; docs/guia-primeira-vez.md §4). The same rules as the
 * social app's: a chapter opens the first time its page is opened, starts the same for everyone and
 * skips nothing. Words: src/ads/i18n/*.ts, keys `guide.*`; the English here is only the fallback.
 * A control that only some roles see (create a campaign, add funds, invite) simply never opens its
 * chapter for the others.
 */
export const ADS_CHAPTERS: readonly GuideChapter[] = [
  {
    // "Get started" is drawn on every manager route while the member has no advertiser account.
    name: 'ads_start',
    route: /^\//,
    steps: [
      {
        targets: [
          target(marker('ads-account-name'), 'guide.accountName', 'Give your advertiser account a name.'),
          target(marker('ads-create-page'), 'guide.createPage', 'Ads run in the name of a Page. Create yours first.'),
        ],
        shape: 'card',
        until: 'tap',
        place: 'below',
      },
      step(target(marker('ads-account-create'), 'guide.accountCreate', 'Create the account to start advertising.'), 'card', { place: 'above' }),
    ],
  },
  {
    name: 'ads_overview',
    route: /^\/$/,
    steps: [step(target(marker('ads-create-campaign'), 'guide.overviewCreate', 'Create your first campaign.'), 'card')],
  },
  {
    name: 'ads_campaigns',
    route: /^\/campaigns\/?$/,
    steps: [step(target(marker('ads-create-campaign'), 'guide.campaignsCreate', 'Every campaign starts here.'), 'card')],
  },
  {
    name: 'ads_builder',
    route: /^\/campaigns\/new\/?$/,
    steps: [
      step(target(marker('ads-builder-name'), 'guide.builderName', 'Name the campaign so you can find it later.'), 'card'),
      step(target(`${marker('ads-builder-objectives')} button`, 'guide.builderObjective', 'Choose what you want people to do.'), 'card'),
      step(target(marker('ads-builder-continue'), 'guide.builderContinue', 'Continue to choose who sees your ad.'), 'card', { place: 'above' }),
    ],
  },
  {
    name: 'ads_creatives',
    route: /^\/creatives\/?$/,
    steps: [step(target(marker('ads-new-creative'), 'guide.creativesNew', 'Upload the image or video of your ad.'), 'card')],
  },
  {
    name: 'ads_billing',
    route: /^\/billing\/?$/,
    // Payment: Ignorar counts as done so the score never requires adding funds.
    dismiss: 'ignore',
    steps: [
      step(target(marker('ads-add-funds'), 'guide.billingAdd', 'Add funds to put your campaigns live.'), 'card'),
      step(target(`${marker('ads-deposit-amounts')} button`, 'guide.billingAmount', 'Choose an amount, or write your own.'), 'card'),
    ],
  },
  {
    name: 'ads_reports',
    route: /^\/reports\/?$/,
    steps: [step(target(marker('ads-report-range'), 'guide.reportsRange', 'Choose the period to see your results.'), 'card')],
  },
  {
    name: 'ads_team',
    route: /^\/team\/?$/,
    // Solo advertisers: Ignorar counts as done — inviting is optional.
    dismiss: 'ignore',
    steps: [step(target(marker('ads-team-invite'), 'guide.teamInvite', 'Invite the people who work with you.'), 'card')],
  },
];
