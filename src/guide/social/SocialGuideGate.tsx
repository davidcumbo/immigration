import { lazy } from 'react';
import { SOCIAL_GUIDE_CHAPTERS } from '../core';
import { GuideGate } from '../GuideGate';

const SocialGuide = lazy(() => import('./SocialGuide'));

/** The social app's guide (immitrip.com), mounted in App.tsx after the welcome stamp. */
export function SocialGuideGate({ userId }: { userId: string }) {
  return <GuideGate storageId={userId} chapterNames={SOCIAL_GUIDE_CHAPTERS} Guide={SocialGuide} />;
}
