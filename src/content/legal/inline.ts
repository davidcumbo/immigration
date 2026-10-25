/**
 * The two inline marks a content string may carry, parsed into tokens — never into HTML.
 *
 *   **bold**              → { kind: 'strong' }
 *   [label](/privacy)     → { kind: 'link' }  a page of this site (an allow-list, optionally with #fragment)
 *   [label](mailto:addr)  → { kind: 'mail' }  one of the site's own contact addresses
 *
 * Anything else — an unknown path, another host, another mailto, a script URL — is NOT a link: the
 * label stays as plain text. The React renderer and the static-HTML renderer both read these
 * tokens, so a content string can never carry markup into either, and a test fails on every
 * target that would degrade (findInvalidInline).
 */

import { CONTACT_ADDRESS_LIST } from './entity';

export type InlineToken =
  | { kind: 'text'; text: string }
  | { kind: 'strong'; text: string }
  | { kind: 'link'; label: string; to: string }
  | { kind: 'mail'; label: string; address: string };

/** The pages of this site a content string may link to. */
export const INTERNAL_LINK_PATHS: readonly string[] = Object.freeze([
  '/', '/about', '/platform', '/investors', '/terms', '/privacy', '/cookies', '/accessibility', '/auth', '/settings',
]);

const MARKS = /(\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^)\s]+\))/g;
const LINK = /^\[([^\]\n]+)\]\(([^)\s]+)\)$/;
const STRONG = /^\*\*([^*\n]+)\*\*$/;
const FRAGMENT = /^#[a-z0-9-]{1,60}$/;

function internalTarget(target: string): boolean {
  const hash = target.indexOf('#');
  const path = hash === -1 ? target : target.slice(0, hash);
  const fragment = hash === -1 ? '' : target.slice(hash);
  return INTERNAL_LINK_PATHS.includes(path) && (fragment === '' || FRAGMENT.test(fragment));
}

function mailTarget(target: string): string | null {
  if (!target.startsWith('mailto:')) return null;
  const address = target.slice('mailto:'.length);
  return CONTACT_ADDRESS_LIST.includes(address) ? address : null;
}

export function parseInline(source: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  for (const part of source.split(MARKS)) {
    if (!part) continue;
    const strong = STRONG.exec(part);
    if (strong) { tokens.push({ kind: 'strong', text: strong[1] }); continue; }
    const link = LINK.exec(part);
    if (link) {
      const [, label, target] = link;
      const address = mailTarget(target);
      if (address) tokens.push({ kind: 'mail', label, address });
      else if (internalTarget(target)) tokens.push({ kind: 'link', label, to: target });
      else tokens.push({ kind: 'text', text: label });
      continue;
    }
    tokens.push({ kind: 'text', text: part });
  }
  return tokens;
}

/** The plain words of a string, marks removed: reading time, meta descriptions, tests. */
export function plainText(source: string): string {
  return parseInline(source).map((token) => (token.kind === 'link' || token.kind === 'mail' ? token.label : token.text)).join('');
}

/** The link targets in a string that would NOT become links — empty when the content is sound. */
export function findInvalidInline(source: string): string[] {
  const invalid: string[] = [];
  for (const part of source.split(MARKS)) {
    const link = LINK.exec(part);
    if (!link) continue;
    const target = link[2];
    if (!mailTarget(target) && !internalTarget(target)) invalid.push(target);
  }
  // An unbalanced mark is a typo that would print as literal asterisks or brackets.
  if (/\*\*/.test(source.replace(MARKS, ''))) invalid.push('unbalanced **');
  if (/[[\]]/.test(source.replace(MARKS, ''))) invalid.push('unbalanced []');
  return invalid;
}
