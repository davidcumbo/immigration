import { LandingAirportScene as SharedLandingAirportScene } from '../lib/landing/LandingAirportScene';
import type { LandingSky } from '../lib/landing/sky';
import { useBusinessT } from './i18n';

export { LANDING_CINEMA_MS, LANDING_CINEMA_REDUCED_MS } from '../lib/landing/LandingAirportScene';

type Props = {
  sky: LandingSky;
  onIntroDone?: () => void;
};

/** Business wrapper — English airport title + shared N'djili cinema scene. */
export function LandingAirportScene({ sky, onIntroDone }: Props) {
  const { t } = useBusinessT();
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
