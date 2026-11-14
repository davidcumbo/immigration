import { distanceMeters } from '../spatial-engine/geoMath';
import {
  TRANSPORT_HUBS,
  TRANSPORT_PROXIMITY_METERS,
  type TransportHub,
} from '../data/transportHubs';

/** Nearest hub within the soft travel radius, or null. */
export function nearestTransportHub(
  latitude: number,
  longitude: number,
  hubs: TransportHub[] = TRANSPORT_HUBS,
  radiusMeters = TRANSPORT_PROXIMITY_METERS,
): TransportHub | null {
  let best: TransportHub | null = null;
  let bestDistance = Infinity;
  for (const hub of hubs) {
    const d = distanceMeters(
      { latitude, longitude },
      { latitude: hub.latitude, longitude: hub.longitude },
    );
    if (d <= radiusMeters && d < bestDistance) {
      best = hub;
      bestDistance = d;
    }
  }
  return best;
}
