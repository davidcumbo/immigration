import React from 'react';
import Markdown, { type Components } from 'react-markdown';

/** No chat draws an image: it would load an address the model wrote — a way for planted text to carry data away. */
const NO_IMAGES = ['img'];

/**
 * react-markdown for what Panfilo.ai writes, in every chat — without images, and memoised: while an
 * answer streams the chat renders every frame, and parsing every earlier message again each time
 * dropped frames, so the new text arrived in clumps. `components` must be a module-level constant, or
 * the memo never holds.
 */
export const ChatMarkdown = React.memo(function ChatMarkdown({ components, children }: { components: Components; children: string }) {
  return <Markdown components={components} disallowedElements={NO_IMAGES}>{children}</Markdown>;
});
