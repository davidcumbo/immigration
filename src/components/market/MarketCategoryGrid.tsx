import { Link } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import { MARKET_CATEGORIES, marketCategoryPath, stripLeadingEmoji } from '../../lib/marketListing';
import './market.css';
import { mediaSrc } from '../../lib/platform';

/**
 * The category pictures: the platform's own files (public/market-categories/v1, one transparent
 * 224px WebP per category, ~10 KB each, cached for a year by public/_headers). A changed picture
 * gets a new folder version, never a rewrite under the same name.
 */
const PICTURES = '/market-categories/v1/';

/**
 * The categories as a grid with no frame at all (owner's rule, 2026-10-09): a picture and a name per
 * category, each one the way into that category's page (products live there; search is on `/market`).
 * `exclude` leaves out the category being shown, for the "other categories" at the foot of its page.
 */
export function MarketCategoryGrid({ label, exclude }: { label: string; exclude?: string }) {
  const { t } = useLanguage();
  const categories = exclude ? MARKET_CATEGORIES.filter((category) => category.id !== exclude) : MARKET_CATEGORIES;

  return (
    <nav aria-label={label} data-guide="market-categories">
      <ul className="market-category-grid">
        {categories.map((category, index) => (
          <li key={category.id}>
            <Link to={marketCategoryPath(category.id)} className="market-category">
              <span className="market-category-media" aria-hidden="true">
                <img
                  src={mediaSrc(`${PICTURES}${category.id}.webp`)}
                  alt=""
                  width={112}
                  height={112}
                  loading={!exclude && index < 9 ? 'eager' : 'lazy'}
                  decoding="async"
                  draggable={false}
                />
              </span>
              <span className="market-category-label">{stripLeadingEmoji(t(category.labelKey))}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
