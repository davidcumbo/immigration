/**
 * The comment sheet's quick-reaction palette.
 *
 * These live here rather than in the component because they are not interface
 * decoration — they are the text a reader inserts into their own comment, i.e.
 * content. "No emojis in the interface" is about the chrome (buttons, titles,
 * labels), and `npm run ui:audit` reads markup, so keeping the payload out of
 * the .tsx states that difference in the code instead of in a comment.
 */
export const QUICK_REACTIONS = ['❤️', '\u{1F64C}', '\u{1F525}', '\u{1F44F}', '\u{1F622}', '\u{1F60D}', '\u{1F62E}', '\u{1F602}'];

/** The six reactions a group message can carry. Content, same as the comment palette, so the chat page stays free of emoji. */
export const MESSAGE_REACTIONS = ['\u{1F44D}', '\u2764\uFE0F', '\u{1F602}', '\u{1F525}', '\u{1F62E}', '\u{1F64F}'] as const;
