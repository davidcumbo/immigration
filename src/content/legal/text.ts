/**
 * The words of a page, in reading order — for the reading time, the SEO checks and the tests.
 * Marks (`**`, `[label](target)`) are removed first, so they never count as words.
 */

import { plainText } from './inline';
import type { Block, SitePage } from './types';

/** Every string a block shows. */
export function blockTexts(block: Block): string[] {
  switch (block.type) {
    case 'p':
    case 'h3':
      return [block.text];
    case 'ul':
    case 'ol':
      return block.items;
    case 'note':
      return [...(block.title ? [block.title] : []), block.text];
    case 'table':
      return [...(block.caption ? [block.caption] : []), ...block.head, ...block.rows.flat()];
    case 'cards':
      return block.items.flatMap((card) => [card.title, card.text]);
    case 'steps':
      return block.items.flatMap((step) => [step.title, step.text]);
    case 'faq':
      return block.items.flatMap((item) => [item.q, item.a]);
    case 'timeline':
      return block.items.flatMap((milestone) => [milestone.year, milestone.title, milestone.text]);
    case 'person':
      return [block.name, block.role, block.text, ...(block.quote ? [block.quote] : [])];
    case 'contact':
      return [];
    case 'sources':
      return block.items.flatMap((source) => [source.label, source.publisher]);
    default: {
      const unreachable: never = block;
      return unreachable;
    }
  }
}

/** All the text a visitor reads on a page: title, lead, summary, headings and blocks. */
export function pageTexts(page: SitePage): string[] {
  return [
    page.title,
    page.intro,
    ...(page.summary ? [page.summary.title, ...page.summary.points] : []),
    ...page.sections.flatMap((section) => [section.heading, ...section.blocks.flatMap(blockTexts)]),
  ];
}

export function wordCount(page: SitePage): number {
  return pageTexts(page)
    .map(plainText)
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;
}

const WORDS_PER_MINUTE = 220;

export function readingMinutes(page: SitePage): number {
  return Math.max(1, Math.round(wordCount(page) / WORDS_PER_MINUTE));
}
