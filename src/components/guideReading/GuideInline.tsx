import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { parseInline } from '../../content/legal/inline';
import { safeContactHref } from '../../lib/safeUrl';

/** Safe **bold** / internal links via the platform inline parser — never HTML. */
export function GuideInline({ source, strongClassName = 'guide-strong' }: { source: string; strongClassName?: string }) {
  return (
    <>
      {parseInline(source).map((token, index) => {
        if (token.kind === 'strong') {
          return <strong key={index} className={strongClassName}>{token.text}</strong>;
        }
        if (token.kind === 'link') {
          return <Link key={index} to={token.to}>{token.label}</Link>;
        }
        if (token.kind === 'mail') {
          return <a key={index} href={safeContactHref(`mailto:${token.address}`)}>{token.label}</a>;
        }
        return <Fragment key={index}>{token.text}</Fragment>;
      })}
    </>
  );
}
