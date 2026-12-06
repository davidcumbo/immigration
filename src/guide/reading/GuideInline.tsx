import { Fragment } from 'react';
import { parseGuideInline } from './inline';

/** Safe **bold** for product education — never HTML. */
export function GuideInline({ source }: { source: string }) {
  return (
    <>
      {parseGuideInline(source).map((token, index) => {
        if (token.kind === 'strong') {
          return <strong key={index} className="guide-strong">{token.text}</strong>;
        }
        return <Fragment key={index}>{token.text}</Fragment>;
      })}
    </>
  );
}
