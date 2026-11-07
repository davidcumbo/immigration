import { pagesDevRedirect } from './pagesDevRedirect';

/**
 * Runs in front of every Function route (public/_routes.json): a request that arrives on a
 * *.pages.dev host is sent to immitrip.com; everything else continues to its route unchanged.
 */
export const onRequest: PagesFunction = ({ request, next }) => pagesDevRedirect(request) ?? next();
