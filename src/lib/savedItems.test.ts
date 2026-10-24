import { describe, expect, it } from 'vitest';
import { presentSavedItem, toPlainText, SAVED_ITEM_SELECT, type SavedItemRow } from './savedItems';

const VIEWER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const POST = '33333333-3333-4333-8333-333333333333';
const SHORT = '44444444-4444-4444-8444-444444444444';
const STAY = '55555555-5555-4555-8555-555555555555';
const GROUP = '66666666-6666-4666-8666-666666666666';

function row(partial: Partial<SavedItemRow>): SavedItemRow {
  return { id: 'saved-1', item_type: 'post', created_at: '2026-09-30T10:00:00+00:00', ...partial };
}

describe('toPlainText', () => {
  it('keeps the words of a rich post and never a tag', () => {
    const text = toPlainText('<p>Olá <strong>mundo</strong></p><p>Linha&nbsp;2 &amp; mais</p><script>x()</script>');
    expect(text).not.toMatch(/[<>]/);
    expect(text).toContain('Olá mundo');
    expect(text).toContain('Linha 2 & mais');
  });

  it('drops the bidirectional and control characters the platform refuses', () => {
    expect(toPlainText('a‮b\u0007c')).toBe('abc');
  });

  it('is empty for anything that is not text', () => {
    expect(toPlainText(null)).toBe('');
    expect(toPlainText({ html: '<p>x</p>' })).toBe('');
  });
});

describe('presentSavedItem', () => {
  it('draws a post with its photo and links to it', () => {
    const view = presentSavedItem(row({
      post_id: POST,
      post: { id: POST, title: 'Visto D7', content: '<p>Passos</p>', image_url: 'https://immitrip.com/media/a.jpg', author: { full_name: 'Ana' } },
    }));
    expect(view).toMatchObject({
      type: 'post',
      available: true,
      title: 'Visto D7',
      text: 'Passos',
      context: 'Ana',
      image: 'https://immitrip.com/media/a.jpg',
      destination: `/post/${POST}`,
    });
  });

  it("falls back to a YouTube post's thumbnail, and keeps a Canvas background for a text post", () => {
    const video = presentSavedItem(row({ post_id: POST, post: { youtube_url: 'https://youtu.be/dQw4w9WgXcQ' } }));
    expect(video.image).toBe('https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
    const canvas = presentSavedItem(row({ post_id: POST, post: { content: 'x', background_id: 'city-01' } }));
    expect(canvas.image).toBe('');
    expect(canvas.canvasId).toBe('city-01');
  });

  it('refuses an image URL that is not http(s) or same-site', () => {
    const view = presentSavedItem(row({ post_id: POST, post: { image_url: 'javascript:alert(1)' } }));
    expect(view.image).toBe('');
  });

  it('marks content that is gone as unavailable instead of inventing it', () => {
    const view = presentSavedItem(row({ post_id: POST, post: null }));
    expect(view.available).toBe(false);
    expect(view.title).toBe('');
  });

  it('gives a Short its poster key and its own route', () => {
    const view = presentSavedItem(row({ item_type: 'short', short_id: SHORT, short: { caption: 'Lisboa', poster_path: 'shorts/x/poster.webp' } }));
    expect(view).toMatchObject({ type: 'short', shortPosterPath: 'shorts/x/poster.webp', destination: `/shorts/${SHORT}`, title: 'Lisboa' });
  });

  it("uses a stay's first photo and its city", () => {
    const view = presentSavedItem(row({
      item_type: 'accommodation',
      accommodation_id: STAY,
      accommodation: { title: 'T1', images: [null, 'https://immitrip.com/media/s.jpg'], location_city: 'Porto', location_country: 'Portugal' },
    }));
    expect(view).toMatchObject({ image: 'https://immitrip.com/media/s.jpg', context: 'Porto, Portugal', destination: `/accommodations/${STAY}` });
  });

  it("never uses a journey's video file as a picture", () => {
    const view = presentSavedItem(row({ item_type: 'journey', journey_id: POST, journey: { title: 'Rota', media_url: 'https://immitrip.com/media/v.mp4' } }));
    expect(view.image).toBe('');
  });

  it('opens a group message in its group, and a direct message with the other person', () => {
    const group = presentSavedItem(row({ item_type: 'message', message_id: POST, message: { group_id: GROUP, body: 'oi' } }));
    expect(group.destination).toBe(`/chat-group/${GROUP}`);

    const mine = presentSavedItem(
      row({ item_type: 'direct_message', direct_message_id: POST, direct_message: { sender_id: VIEWER, receiver_id: OTHER, content: 'olá' } }),
      VIEWER,
    );
    expect(mine.destination).toBe(`/messages?type=user&id=${OTHER}`);
    const theirs = presentSavedItem(
      row({ item_type: 'direct_message', direct_message_id: POST, direct_message: { sender_id: OTHER, receiver_id: VIEWER, content: 'olá' } }),
      VIEWER,
    );
    expect(theirs.destination).toBe(`/messages?type=user&id=${OTHER}`);
  });

  it('builds no route from a malformed target id', () => {
    const view = presentSavedItem(row({ post_id: '../../admin', post: { title: 'x' } }));
    expect(view.destination).toBeNull();
  });

  it('draws a market product with its picture and price, and links to its listing', () => {
    const view = presentSavedItem(row({
      item_type: 'market_item',
      market_item_id: STAY,
      market_item: { id: STAY, name: 'Ténis', price: '125', image: 'https://immitrip.com/t.jpg', is_digital: false, status: 'active' },
    }));
    expect(view).toMatchObject({ type: 'market_item', available: true, title: 'Ténis', context: 'PpC 125.0', image: 'https://immitrip.com/t.jpg', destination: `/market/${STAY}` });
    // A listing RLS no longer returns, or one that is not on sale (paused, sold out, archived), reads as unavailable.
    expect(presentSavedItem(row({ item_type: 'market_item', market_item_id: STAY, market_item: null })).available).toBe(false);
    expect(presentSavedItem(row({ item_type: 'market_item', market_item_id: STAY, market_item: { id: STAY, name: 'Ténis', price: '125', image: null, is_digital: false, status: 'sold_out' } })).available).toBe(false);
  });
});

describe('SAVED_ITEM_SELECT', () => {
  it('names the table and the foreign key of every profile embed (profiles_private shares the keys)', () => {
    expect(SAVED_ITEM_SELECT).not.toMatch(/:sender_id\(/);
    expect(SAVED_ITEM_SELECT).toContain('profiles!messages_sender_id_fkey');
    expect(SAVED_ITEM_SELECT).toContain('profiles!direct_messages_sender_id_fkey');
    expect(SAVED_ITEM_SELECT).toContain('profiles!posts_author_id_fkey');
  });

  it('signs a post with the person who wrote it, never with a page', () => {
    // A specialist's page is their profile (one profile per person, 2026-10-23).
    expect(SAVED_ITEM_SELECT).not.toMatch(/business/);
    expect(presentSavedItem(row({ post_id: POST, post: { author: { full_name: 'Ana' } } })).context).toBe('Ana');
  });

  it('reads the product embed, with the columns the tile needs and neither the seller nor the description', () => {
    expect(SAVED_ITEM_SELECT).toContain('market_item_id,');
    expect(SAVED_ITEM_SELECT).toMatch(/market_item:market_items\([^)]*\bimage\b[^)]*\bstatus\b[^)]*\)/);
    expect(SAVED_ITEM_SELECT).not.toMatch(/market_items\([^)]*(seller|description|organization)/);
  });
});
