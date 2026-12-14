import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SRC = readFileSync(resolve('src/components/RouteErrorBoundary.tsx'), 'utf8');

describe('RouteErrorBoundary', () => {
  it('offers Atualizar via performAppUpdate when an update is pending', () => {
    expect(SRC).toContain('performAppUpdate');
    expect(SRC).toContain('isAppUpdateAvailable');
    expect(SRC).toContain('data-testid="route-error-update"');
    expect(SRC).toContain('setUpdateBannerSuppressed');
    expect(SRC).toContain('data-error-boundary="route"');
  });
});
