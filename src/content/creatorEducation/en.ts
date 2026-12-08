/**
 * Creator education — one language pack (lazy-loaded on the page).
 * Keep packs separate so a weak network only downloads the delivery language.
 */
import {
  SERVICE_CREATE_MIN_COMPANIONS,
  SPECIALIST_MIN_COMPANIONS,
} from '../../lib/specialistCompanions';
import type { CreatorEducationGuide } from './types';
import { buildSections } from './shared';

const COMPANIONS_SPECIALIST = SPECIALIST_MIN_COMPANIONS;
const COMPANIONS_SERVICES = SERVICE_CREATE_MIN_COMPANIONS;

export const guide: CreatorEducationGuide = {
  title: 'Creator education',
  heroTitle: 'Training for HIMMIH TRIP CREATORS.',
  seoDescription: 'Creator training on HIMMIH TRIP: companions, community chats, bookings, services, engagement, article recommendations, YouTube videos and rules — a clear guide for specialists.',
  intro: 'A practical guide to the specialist hub: **companions**, **community chats**, **bookings**, **services**, **schedule**, **mentoring**, **engagement**, **article recommendations**, **YouTube videos** and rules. Written for beginners — clear reading, concrete steps, no needless jargon.',
  themeLabel: 'Theme',
  searchPlaceholder: 'Search this guide…',
  filterThemes: 'Guide themes',
  filterAll: 'All themes',
  emptySearch: 'No theme matches your search. Try other words or clear the filter.',
  ctaPanfilo: 'Open the Panfilo.ai page',
  ctaBusiness: 'Open HIMMIH Business',
  ctaAds: 'Open HIMMIH Ads',
  ctaServices: 'Go to Services',
  ctaSchedule: 'Go to Schedule',
  sections: buildSections([
    {
      heading: 'Where to start',
      quote: '**Trust** in the profile first; publishing rhythm next; monetisation only after that.',
      paragraphs: [
        'The hub brings together a specialist’s day: publish, reply, take **bookings** and see what works.',
        'You do not need everything on day one. Treat each theme as a short lesson — finish one, practise, then move on.',
        'Overview is your map: week, analytics, community, **services** and monetisation. Use it to choose the next step, not to compare vanity numbers.',
        'If your page is not **verified** yet, prioritise a true identity, a clear photo and an honest description — **verification** unlocks tools such as **Panfilo.ai Mode**.',
      ],
      items: [
        'Make sure your **specialist page** is active.',
        'Complete name, photo and cover: first impression before any booking.',
        'Publish regularly and reply clearly.',
        'Block 15 minutes a day for **comments** and pending requests.',
        'Return to this guide when you change stage (**companions** → **services** → **mentoring**).',
      ],
    },
    {
      heading: 'Reach more **companions**',
      quote: '**Companions** grow from **trust** and real conversation — never from shortcuts.',
      paragraphs: [
        `On **HIMMIH TRIP**, “**companions**” are people who accompany you. You need at least ${COMPANIONS_SPECIALIST} to register a **specialist page**, and ${COMPANIONS_SERVICES} to create **services**.`,
        'Sustainable growth comes from useful content, steady presence and replies to **comments**.',
        'Take a strong part in the **community chats** that match your audience: answer questions, support people and show your work with respect. That builds **trust**, creates **safety** and adds **companions** — so anyone can request your **services** easily.',
        'People who feel heard are more likely to accompany you. A strong post without conversation fades; a simple post with clear replies builds habit.',
        'Share your public page and your work. Never trade sensitive data, upfront cash or vague promises for follows.',
      ],
      items: [
        'Pick the **community chats** for your target audience and show up every day with useful replies.',
        'Publish posts and **Shorts** that answer real questions.',
        'Reply to this week’s **comments** (Community on the hub).',
        'Keep a steady rhythm of stories and posts.',
        'State in your profile what help you give — and what you do not.',
        'Avoid gimmicks: inflated numbers without value destroy **trust**.',
      ],
      alerts: [
        'Avoid giving a **bad impression** or raising **distrust** whenever you can. Members can **report** you and that harms your account. In serious cases — **harassment**, abuse of **services** or **threats** — you can be located and face **criminal liability**. **HIMMIH** has control of everything on the platform. The best path is to work, support people and earn **revenue** — that is what matters.',
      ],
    },
    {
      heading: 'Reach more **bookings**',
      quote: 'A clear booking (service + price + slot) reduces hesitation.',
      paragraphs: [
        'A booking happens when a member picks one of your **services** and an open slot.',
        'Clear title, description, duration, price and availability make booking easier.',
        'Approved and completed **bookings** are the strongest signal that your work helps real people.',
        'Slow answers to pending requests cool the decision — treat **Agenda** as a professional inbox.',
      ],
      items: [
        'Create **services** that are easy to understand (what is in and out).',
        'Keep the weekly **schedule** updated.',
        'Answer **Agenda** requests quickly.',
        'After a session, kindly invite a review.',
        'If you need a break, pause the service instead of leaving ghost slots.',
      ],
    },
    {
      heading: 'Using the platform as a creator or specialist',
      quote: 'Creators publish; specialists add **services**, **schedule** and professional responsibility.',
      paragraphs: [
        'As a creator you publish to the feed, **Shorts** and stories. As a specialist you also add **services**, **schedule**, **Finance** and **Panfilo.ai Mode** (**verified** pages).',
        'The hub summarises the week: analytics, content, community, **services** and monetisation.',
        'Treat content and service as one business: the post teaches; the service deepens; the booking delivers.',
        'Keep prices honest and stable. Sudden unexplained changes create distrust.',
      ],
      items: [
        'Analytics: views, **engagement** and **companions** over time.',
        'Content: latest post and this week’s pace.',
        'Community: unanswered **comments** this week.',
        '**Services** and **Agenda**: booked and still pending.',
        '**Panfilo.ai Mode**: **verified** only — you choose whether to receive requests.',
      ],
    },
    {
      heading: '**Services** and **schedule**',
      quote: 'A clean calendar beats ten confusing **services**.',
      paragraphs: [
        'A service is what the member books (consultation, document review, video session, and so on).',
        'The **schedule** is one weekly calendar shared by all your **services**.',
        `You can create **services** only after you have at least ${COMPANIONS_SERVICES} **companions**. Until then, build profile and content.`,
        'Set duration, price, currency and automatic or manual confirmation. If **face-to-face** video is offered, say so clearly.',
      ],
      items: [
        'Write what to bring and what is not included.',
        'Pause a service to stop new **bookings** without deleting it.',
        'Do not remove a service with upcoming **bookings** — cancel or complete first.',
        'Review the **schedule** at the start of each week.',
        'Align timezone and duration with your real day — repeated no-shows cost the page.',
      ],
    },
    {
      heading: 'Online **mentoring** (chat and **face-to-face** video)',
      quote: 'The video room is for approved **bookings**; your professional agreement remains yours.',
      paragraphs: [
        'You can help by message and, when the service and booking allow it, by video call inside **HIMMIH TRIP**.',
        'The platform video room is for approved video **bookings**.',
        'Payment is agreed between you and the member; **HIMMIH TRIP** connects people — it does not replace your professional agreement.',
        'Stay professional: never ask for passwords, bank codes or documents outside safe flows.',
      ],
      items: [
        'State what is included (length, materials, limits).',
        'Join only when the booking is approved and on time.',
        'If you cannot attend, say so early and reschedule.',
        'End with clear next steps in writing.',
        'Never share a client’s data on another channel without need and consent.',
      ],
      alerts: [
        'In mentoring and chat, avoid anything that creates **distrust**. **Reports** hurt the account; **harassment**, abuse of **services** and **threats** can bring **criminal consequences** — **HIMMIH** has control of everything. Focus on solid support and earning **revenue** through serious work.',
      ],
    },
    {
      heading: '**Engagement** and why **comments** matter',
      quote: 'A replied comment invites the next question — and often a booking.',
      paragraphs: [
        '**Engagement** is likes, **comments**, shares and views. It is not a vanity contest — it shows that content helps someone.',
        'Replying multiplies reach: people return to creators who converse. An ignored comment cools the thread.',
        'In the **community chats** for your audience, participate strongly and often: help without pressure, explain clearly and show you are trustworthy. That presence builds **safety**, more **companions** and natural **service** requests.',
        'Prioritise this week’s unanswered **comments** (Community on the hub). Reply with respect, even to simple questions.',
        'You can invite the right consultation without pressure: “I can help with this in a session” beats spam.',
      ],
      items: [
        'Reserve daily time for **comments** and for the **community chats** of your audience.',
        'Do not use **comments** or chats for insults, spam or third-party private data.',
        'When the question is complex, point to the right service.',
        'Thank useful feedback — it reinforces asking.',
        'Measure quality: conversations that become **bookings** matter more than lone likes.',
      ],
      alerts: [
        'A bad impression and distrust destroy your work. Avoid them whenever you can: **reports** harm the account; **harassment**, abuse of **services** and **threats** can lead to **criminal liability** — **HIMMIH** has control of everything. Work, support people and earn **revenue**: that is what matters.',
      ],
    },
    {
      heading: 'Grow fast with **recommended articles**',
      quote: 'Every **Yes** on your article opens your profile, posts and Shorts to the companions and people accompanied by whoever recommended you.',
      paragraphs: [
        'On your articles, the platform asks at the top and at the end: **“Do you recommend this content?”** with **Yes** or **No**.',
        'The more readers say **Yes**, the more those people’s **companions** and **accompanied** contacts see your articles, posts, Shorts and profile in their feeds — that is how you rise for many people, organically.',
        '**Client ratings** on your page **restrict** that boost: even with many **Yes** votes, a weak average rating cuts reach. Care for service and ratings as carefully as for publishing.',
        'Write useful, honest articles; the recommendation ask is already in the reader. Do not create shortcuts or trade votes outside the rules.',
      ],
      items: [
        'Publish clear articles about what you truly help with.',
        'Reply to article comments — conversation brings more reads and more **Yes**.',
        'Keep solid client **ratings**: they protect or limit recommendations.',
        'Pair articles with posts, Shorts and **YouTube videos**: the social boost spreads all your content.',
        'Read this guide and watch the hub after each strong article.',
      ],
    },
    {
      heading: 'Publish **YouTube videos** and grow on two platforms',
      quote: 'Connecting your channel to the feed is a **HIMMIH TRIP** **differentiator**: you raise **YouTube** views while you grow here. You will not find this model on another social space.',
      paragraphs: [
        'On **HIMMIH TRIP** you do not upload the video file. You publish the **link** of a **YouTube** video that is already on your channel. Members watch it in the feed; the content remains available on **YouTube**. You grow on **two platforms** with one creative effort.',
        'How to publish: open **Create Post**. In the composer, choose the **Video** type. Paste the link from the video’s **Share** button on **YouTube** and confirm the preview. Write the **title** (required) and, if you wish, a description. Fill in **hashtags** and the **route phrase** — both required, so Paths can show the video to people searching that theme. Pick groups if useful, then tap **Post**. After it is published, a video post **cannot be edited**.',
        'Useful, well-made content brings many **YouTube views from HIMMIH TRIP**: every play and every conversation in the feed sends attention to your channel. Care for title, clarity and usefulness — **trust** and **earnings** rise here and outside. **HIMMIH TRIP** is the best place to grow with your **creativity**.',
      ],
      items: [
        'In the composer, choose **Video** and paste only valid **YouTube** links; the preview confirms the link is correct.',
        'Complete **title**, **hashtags** and **route phrase** before you **Post** — without them the platform will not accept the video.',
        'Align the title with what the video on your channel actually delivers: **trust** crosses both platforms.',
        'Reply to **comments** in the feed: conversation on **HIMMIH TRIP** strengthens people who also follow you on **YouTube**.',
        'Treat each video as solid content: steady quality multiplies the **YouTube** **views** that start here.',
        'Combine videos with posts, Shorts and articles; watch the hub after each publication.',
      ],
    },
    {
      heading: 'Rules so you are not **banned** or **restricted**',
      quote: 'Promise only what the platform and your professional ethics let you deliver.',
      paragraphs: [
        'The platform protects members and specialists. Serious breaches (fraud, harassment, spam, illegal content, scams) can restrict the page or ban the account.',
        'Do not promise visas, impersonate authorities, or ask for hidden payments inside platform chat.',
        'Keep page and content truthful: identity, prices and what the service includes.',
        'Handle client data carefully: only what is needed, only in the right places on the platform.',
      ],
      items: [
        'Do not publish illegal content, hate, spam or sexual material involving minors.',
        'Do not bypass blocks, reports or moderation decisions.',
        'If the page is deactivated or rejected, read the team message and fix what they ask.',
        'Document important client agreements clearly.',
        'When unsure, choose the most transparent option — **trust** is the main asset.',
      ],
      alerts: [
        'Always avoid a **bad impression** and **distrust**: members can **report** you and harm your account. In serious cases — **harassment**, abuse of **services**, **threats** — you can be located easily and face **criminal liability**. **HIMMIH** has control of everything. The best thing to do is work, support people and earn **revenue** — that is what matters.',
      ],
    },
    {
      heading: 'Preparing a client’s process with **Panfilo.ai**',
      quote: 'You guide the human; **Panfilo.ai** helps the member prepare the process in parallel.',
      paragraphs: [
        'As a specialist you can guide the client while the member prepares their own process with **Panfilo.ai** — plan, documents, interviews and proposal requests to **verified** specialists.',
        '**Panfilo.ai Mode** (on your hub) lets **Panfilo.ai** ask you for **proposals** when a member needs human help.',
        'It requires a **verified page**; you choose whether to receive requests and how many.',
        'When a request arrives, answer with a clear proposal: scope, timeline and price. Never ask for passwords or payments inside the **Panfilo.ai** chat.',
      ],
      items: [
        'Open the **Panfilo.ai** page to see what the member already knows.',
        'Keep **proposals** honest and aligned with your real service.',
        'Payment is agreed like other **bookings**.',
        'If they ask for an adjustment, reply with clarity and realistic timelines.',
        'Use **Panfilo.ai Mode** only when you can deliver.',
      ],
    },
    {
      heading: '**HIMMIH Business**',
      quote: 'Organisations, teams and Talent live in Business — with its own sign-in.',
      paragraphs: [
        '**HIMMIH Business** is the space for organisations: plans, team, Talent (jobs), **Panfilo.ai** for business and shop.',
        'If you represent an organisation, you may want to open Business from here.',
        'Sign-in uses a dedicated handoff (it does not share the social site cookie).',
        'Plans and permissions decide what the team can do — invites, openings and advanced tools follow Business rules.',
      ],
      items: [
        'Use the button below only if you are the right organisation contact.',
        'Do not mix your personal **specialist page** with the organisation account.',
        'Read your organisation’s policies before posting jobs.',
        '**Panfilo.ai** for business spends the organisation’s allowance, not your personal one.',
      ],
    },
    {
      heading: 'HIMMIH Ads',
      quote: 'Ads widen reach; platform policies decide what may be promoted.',
      paragraphs: [
        '**HIMMIH Ads** is the platform’s ad manager for campaigns that follow **HIMMIH TRIP** advertising policies.',
        'Stricter rules apply to sensitive topics — read them before you spend.',
        'To reach more people with ads, open Ads with the button below. Ads uses its own sign-in.',
        'A good ad reinforces honest content and **services**; it does not replace **trust** or comment conversation.',
      ],
      items: [
        'Start with a clear goal (page visits, **bookings**, recognition).',
        'Align creative with what your profile actually offers.',
        'Watch results and pause what does not serve the member.',
        'Never use ads for promises forbidden by platform rules.',
      ],
    },
  ]),
};

export default guide;
