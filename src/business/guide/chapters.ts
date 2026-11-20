import { marker, step, target, type GuideChapter } from '../../guide/chapters';

/**
 * HIMMIH Business' first-visit guide (business.immitrip.com; docs/guia-primeira-vez.md §4). The same
 * rules as the social app's: a chapter opens the first time its page is opened, starts the same for
 * everyone and skips nothing. Words: src/business/i18n/*.ts, keys `guide.*`; the English here is only the
 * fallback. A control that only some roles or plans see simply never opens its chapter for the others.
 */
export const BUSINESS_CHAPTERS: readonly GuideChapter[] = [
  {
    // "Get started" is drawn on every route while the member has no organization.
    name: 'biz_start',
    route: /^\//,
    steps: [step(target(marker('biz-create-org'), 'guide.startCreate', 'Create your organization to begin.'), 'card')],
  },
  {
    name: 'biz_create',
    route: /^\/new\/?$/,
    steps: [
      step(target(marker('biz-org-name'), 'guide.createName', "Write your organization's name."), 'card'),
      step(target(marker('biz-org-submit'), 'guide.createSubmit', 'All filled in? Create the organization.'), 'card', { place: 'above' }),
    ],
  },
  {
    name: 'biz_verify',
    route: /^\/verification\/?$/,
    steps: [
      step(target(marker('biz-verify-name'), 'guide.verifyName', 'Use the legal name, as in your registration.'), 'card'),
      step(target(marker('biz-verify-submit'), 'guide.verifySubmit', 'Send it: a verified organization can publish jobs and products.'), 'card', { place: 'above' }),
    ],
  },
  {
    name: 'biz_members',
    route: /^\/members\/?$/,
    // Solo founders: Ignorar counts as done — inviting a team is optional.
    dismiss: 'ignore',
    steps: [
      step(target(marker('biz-invite'), 'guide.membersInvite', 'Invite your team.'), 'card'),
      step(target(marker('biz-invite-email'), 'guide.membersEmail', 'Write their e-mail, choose the role and send.'), 'card'),
    ],
  },
  {
    name: 'biz_jobs',
    route: /^\/jobs\/?$/,
    steps: [step(target(marker('biz-new-job'), 'guide.jobsNew', 'Open your first job.'), 'card')],
  },
  {
    name: 'biz_job_editor',
    route: /^\/jobs\/new\/?$/,
    steps: [
      step(target(marker('biz-job-title'), 'guide.jobTitle', 'Write the job title.'), 'card'),
      step(target(marker('biz-job-save'), 'guide.jobSave', 'Save it as a draft. You publish it when it is ready.'), 'card', { place: 'above' }),
    ],
  },
  {
    name: 'biz_talents',
    route: /^\/talents\/?$/,
    steps: [step(target(marker('biz-talents-search'), 'guide.talentsSearch', 'Search for talents by skill, language or country.'), 'card')],
  },
  {
    name: 'biz_panfilo',
    route: /^\/advocacia(\/panfilo)?\/?$/,
    steps: [step(target(`${marker('biz-panfilo-suggestions')} button`, 'guide.panfiloAsk', 'Ask Panfilo.ai for help with your organization.'), 'cloud')],
  },
  {
    name: 'biz_plan',
    route: /^\/plan\/?$/,
    // Payment: Ignorar counts as done so the score never requires a purchase.
    dismiss: 'ignore',
    steps: [step(target(marker('biz-plan-pay'), 'guide.planPay', 'Choose a plan and how to pay for it.'), 'card')],
  },
  {
    name: 'biz_market',
    route: /^\/market\/?$/,
    steps: [step(target(marker('biz-new-product'), 'guide.marketNew', 'Add your first product to the shop.'), 'card')],
  },
];
