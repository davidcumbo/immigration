/**
 * Panfilo.ai guide — one language pack (lazy-loaded on the page).
 */
import type { PanfiloGuide } from './types';
import { sections } from './shared';

export const guide: PanfiloGuide = {
  kicker: 'HIMMIH TRIP',
  title: 'PANFILO.ai',
  heroTitle: 'The **Panfilo.ai** profile on HIMMIH TRIP.',
  intro: '**Panfilo.ai** is the **HIMMIH TRIP** assistant for anyone planning to travel, study, work or live in another country. It helps you understand your case, organise what is missing and prepare each step. It **does not decide** a visa and it **does not replace** a lawyer or an authority.',
  themeLabel: 'Theme',
  searchPlaceholder: 'Search this guide…',
  filterThemes: 'Guide themes',
  filterAll: 'All themes',
  emptySearch: 'No theme matches your search. Try other words or clear the filter.',
  sections: sections([
    {
      heading: 'What it is',
      quote: 'A conversation tied to your plan — **nothing changes** without your confirmation.',
      paragraphs: [
        'It is a conversation about your case, tied to what is already on the platform: your **plan**, your **documents**, your tasks and the **services** that exist on **HIMMIH TRIP**.',
        'Nothing is changed, sent or booked without your confirmation. When the answer needs a person, **Panfilo.ai** asks verified specialists for **proposals**. Payment is arranged with the specialist. **Panfilo.ai** never asks for payments, passwords or codes.',
      ],
    },
    {
      heading: 'What it helps with',
      quote: 'For the moments when the process stops because the **next step** is unclear.',
      paragraphs: ['It is for the moments when the process stops because the next step is not clear.'],
      items: [
        'You do not know where to start: you describe the situation and you get a path, a **plan** and a list of what is missing.',
        'Your **documents** are scattered, or you are not sure a file is the right one: you add it and you get a reading — whether it is acceptable, what to fix and what is still missing.',
        'The interview worries you: you practise a visa, border or protection simulation, or you clear up questions before the day.',
        'The case needs a person and there is no listed service for it: **Panfilo.ai** asks for **proposals**. You decide whether to accept.',
        'You look for work, housing, communities, events or a specialist from your own case, inside **HIMMIH TRIP**.',
      ],
    },
    {
      heading: 'How to use it',
      quote: 'Start from where you are. You can stop and continue — the plan stays on the **Travel Panel**.',
      paragraphs: ['Start from where you are. You can stop and continue later: the plan stays on the **Travel Panel**.'],
      items: [
        'Describe the situation: origin, destination, studies, work, family or deadlines.',
        'Review the **plan**, the tasks and the **document** list.',
        'Add the files you already have and read what **Panfilo.ai** says about each one.',
        'Practise the interview, or ask what is still unclear.',
        'If you need a person, ask the specialists to answer with a **proposal**.',
      ],
    },
    {
      heading: 'How usage is counted',
      quote: 'The percentage on screen is the share of session and week **allowance** already used.',
      paragraphs: [
        'Each answer uses part of your plan’s **session allowance** and part of the **weekly allowance**. The percentage on the screen is the share of that allowance already used.',
        'A short question uses less than a long conversation, a document or a long preparation. The spend follows the size of what you asked and of what was answered.',
        'Before the answer, enough is reserved for it. At the end only what was used stays, and the rest returns to the session and the week. The percentage moves back to the real amount.',
        'A session lasts a few hours and then starts again. The week starts again on the plan’s cycle. When the plan allowance runs out, extra **credits** are used. Documents and photos have their own weekly allowance.',
      ],
    },
    {
      heading: 'What it does not do',
      quote: 'It helps you prepare — it **does not decide** visas or speak for an authority.',
      paragraphs: [
        'It does not grant visas, it does not speak for a consulate and it is not legal advice. A document reading helps you prepare. It is not a decision by an authority.',
        'It does not ask you to pay inside the conversation, and it does not ask for passwords or codes. A booking or a proposal goes ahead only after you confirm.',
      ],
    },
  ], ['what', 'problems', 'how', 'usage', 'limits']),
  start: 'Open my journey',
  credits: 'See the allowance and credits',
};

export default guide;
