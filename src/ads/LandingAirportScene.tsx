import { LandingAirportScene as SharedLandingAirportScene } from '../lib/landing/LandingAirportScene';
import type { LandingSky } from '../lib/landing/sky';
import { useAdsT } from './i18n';

type Props = {
  sky: LandingSky;
  onIntroDone?: () => void;
};

/** Ads wrapper — English airport title + shared N'djili cinema scene. */
export function LandingAirportScene({ sky, onIntroDone }: Props) {
  const { t } = useAdsT();
  return (
    <SharedLandingAirportScene
      sky={sky}
      onIntroDone={onIntroDone}
      copy={{
        place: t('landing.airport.place'),
        title: t('landing.airport.title'),
        tagline: t('landing.airport.tagline'),
        credit: t('landing.airport.credit'),
      }}
    />
  );
}
