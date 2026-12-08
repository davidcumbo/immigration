import { Link } from 'react-router-dom';
import {
  platformVersionCopy,
  type PlatformLocale,
} from './platformVersion';

type Props = {
  language?: PlatformLocale;
  /** e.g. "Business", "Ads" — omitted on the main social Settings. */
  productLine?: string;
  /** Optional About route (main app only). */
  aboutTo?: string;
  aboutLabel?: string;
  className?: string;
};

/**
 * Settings version block: brand, version, release note, build date, copyright.
 * Muted, centered, no card — information only.
 */
export function PlatformVersionFooter({
  language = 'en',
  productLine,
  aboutTo,
  aboutLabel,
  className = '',
}: Props) {
  const copy = platformVersionCopy(language, productLine);
  return (
    <footer
      className={`mt-12 mb-4 flex flex-col items-center text-center select-none ${className}`.trim()}
      aria-label={`${copy.brand} ${copy.version}`}
      data-testid="platform-version-footer"
    >
      <p className="text-xs font-semibold tracking-wide text-[#d7dadc]">{copy.brand}</p>
      <p className="mt-3 text-[12px] tabular-nums text-[#818384]">{copy.version}</p>
      <p className="mt-1 text-xs text-[#818384]">{copy.release}</p>
      <p className="mt-1 text-xs opacity-80 text-[#818384]">{copy.build}</p>
      {aboutTo && aboutLabel ? (
        <Link
          to={aboutTo}
          className="mt-3 text-xs font-semibold text-[#1d9bf0] hover:text-[#1a8cd8] transition-colors"
        >
          {aboutLabel}
        </Link>
      ) : null}
      <p className="mt-4 text-xs opacity-70 text-[#818384]">{copy.copyright}</p>
    </footer>
  );
}
