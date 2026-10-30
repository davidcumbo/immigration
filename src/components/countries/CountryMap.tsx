import { useQuery } from '@tanstack/react-query';
import { loadCountryMap } from '../../lib/geo/countryMap';
import { queryKeys } from '../../lib/queryKeys';

/**
 * The country on a map: its outline in the platform's blue, the land around it in grey, the sea
 * as the page's recessed background. Drawn from one small static file (lib/geo/countryMap.ts); while
 * it loads, a box of the same size holds its place, and if it cannot load the map is simply left out.
 */
export function CountryMap({ code, label }: { code: string; label: string }) {
  const { data, isError } = useQuery({
    queryKey: queryKeys.reference.countryMap(code),
    queryFn: () => loadCountryMap(code),
    staleTime: Infinity,
    gcTime: 30 * 60 * 1000,
    retry: 1,
  });

  if (isError) return null;
  if (!data) return <div className="country-map country-map--loading" aria-hidden="true" />;
  return (
    <figure className="country-map" style={{ aspectRatio: `${data.width} / ${data.height}` }}>
      <svg viewBox={`0 0 ${data.width} ${data.height}`} role="img" aria-label={label} preserveAspectRatio="xMidYMid slice">
        <path className="country-map-land" d={data.land} />
        <path className="country-map-country" d={data.country} />
        {data.ring && <circle className="country-map-ring" cx={data.ring[0]} cy={data.ring[1]} r={9} />}
      </svg>
    </figure>
  );
}
