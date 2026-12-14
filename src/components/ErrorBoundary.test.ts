import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Root ErrorBoundary is the last screen a crashed tab can show. It must speak the
 * platform's language (design tokens + i18n keys) — never a hardcoded English-only
 * strip that ignores Aparência and the account language.
 */
const SRC = readFileSync(resolve('src/components/ErrorBoundary.tsx'), 'utf8');

describe('root ErrorBoundary', () => {
  it('reads copy from the loaded locale (somethingWentWrong / reloadPage)', () => {
    expect(SRC).toContain('getLoadedLocale');
    expect(SRC).toContain('loadLocale');
    expect(SRC).toContain('resolveInitialLanguage');
    expect(SRC).toContain('somethingWentWrong');
    expect(SRC).toContain('reloadPage');
    // Not the only path: English remains a fallback when the dictionary is absent.
    expect(SRC).toMatch(/Something went wrong\./);
    expect(SRC).toMatch(/Reload Page/);
  });

  it('draws the platform empty-state card, not a bare black English strip', () => {
    expect(SRC).toContain('ui-card');
    expect(SRC).toContain('ui-empty');
    expect(SRC).toContain('ui-empty-title');
    expect(SRC).toContain('ui-empty-action');
    expect(SRC).toContain('bg-accent');
    expect(SRC).toContain('text-black');
    expect(SRC).toContain('font-black');
    expect(SRC).not.toMatch(/from 'lucide-react'/);
    expect(SRC).toContain('data-error-boundary="root"');
  });

  it('offers Atualizar when a newer version is pending, without pulling the public SW', () => {
    expect(SRC).toContain('isDeployUpdateAvailable');
    expect(SRC).toContain('data-testid="root-error-update"');
    expect(SRC).toContain('setUpdateBannerSuppressed');
    expect(SRC).toContain('DEPLOY_UPDATE_FLAG');
    // Shared with the staff console — must never reach serviceWorker / appUpdate.
    expect(SRC).not.toMatch(/from ['"][^'"]*serviceWorker['"]/);
    expect(SRC).not.toMatch(/from ['"][^'"]*appUpdate['"]/);
    expect(SRC).not.toMatch(/import\(['"][^'"]*appUpdate['"]\)/);
  });
});


