/**
 * Distinct name colours for multi-party chat bubbles.
 * Stable per sender id so the same person keeps the same colour in a topic.
 * Two palettes: one that reads on the dark inbound bubble, one on the light.
 * No yellow/gold (platform chrome rule) — rose / teal / violet / etc.
 */

/** On dark inbound (#262629) — vivid names like group chats show. */
const ON_DARK = [
  '#FF7AB6', // rose
  '#2DD4BF', // teal
  '#7DD3FC', // sky
  '#C4B5FD', // violet
  '#86EFAC', // green
  '#FDA4AF', // pink
  '#67E8F9', // cyan
  '#A5B4FC', // indigo
  '#F9A8D4', // blossom
  '#6EE7B7', // mint
] as const;

/** On light inbound (#e9e9eb) — deeper tones for AA on pale grey. */
const ON_LIGHT = [
  '#BE185D', // rose
  '#0F766E', // teal
  '#0369A1', // sky
  '#6D28D9', // violet
  '#15803D', // green
  '#9F1239', // pink
  '#0E7490', // cyan
  '#4338CA', // indigo
  '#9D174D', // blossom
  '#047857', // mint
] as const;

function hashId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) {
    h = (h * 31 + id.charCodeAt(i)) >>> 0;
  }
  return h;
}

/** Colour for this sender's name inside an inbound bubble. */
export function chatSenderNameColor(senderId: string, lightBubble: boolean): string {
  const palette = lightBubble ? ON_LIGHT : ON_DARK;
  if (!senderId) return palette[0]!;
  return palette[hashId(senderId) % palette.length]!;
}
