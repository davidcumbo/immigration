import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const profileSource = fs.readFileSync(path.join(process.cwd(), 'src/pages/ProfilePage.tsx'), 'utf8');
const businessSource = fs.readFileSync(path.join(process.cwd(), 'src/components/BusinessPage.tsx'), 'utf8');
const identity = profileSource.slice(
  profileSource.indexOf('Instagram-inspired identity'),
  profileSource.indexOf('Compact community summary'),
);

describe('profile header layout', () => {
  it('orders name, optional leadership title and metrics in one identity stack', () => {
    const name = identity.indexOf("profile.full_name || 'Utilizador'");
    const title = identity.indexOf("profile.platform_role === 'leader'");
    const metrics = identity.indexOf('userPosts?.length || 0');

    expect(name).toBeGreaterThan(-1);
    expect(title).toBeGreaterThan(name);
    expect(metrics).toBeGreaterThan(title);
  });

  it('uses the same avatar sizing, overlap and verification badge as the business page', () => {
    const sharedAvatarFragments = [
      'relative -mt-10 shrink-0 sm:-mt-12',
      'h-24 w-24 overflow-hidden rounded-full border-4 border-background bg-surface-2 sm:h-28 sm:w-28',
      'absolute bottom-1 right-1 flex h-6 w-6 items-center justify-center rounded-full border-2 border-background bg-accent text-black',
      '<Check size={14} strokeWidth={3} />',
    ];

    for (const fragment of sharedAvatarFragments) {
      expect(identity).toContain(fragment);
      expect(businessSource).toContain(fragment);
    }
  });

  it('uses the translated cover CTA instead of hard-coding a slide count', () => {
    expect(profileSource).toContain("indicatorText={t('profileCoverClickCta') || 'CLICK!'}");
  });
});
