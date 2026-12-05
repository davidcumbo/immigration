/**
 * Destinos globe style helpers — delegates to the platform MapTiler cleaner so
 * white POI pins stay off every map on the platform.
 */

export {
  isPlatformPoiLayerId as isDeclutterGlobeLayerId,
  platformPoiLayerIds as declutterGlobeLayerIds,
  type PlatformMapLayer as GlobeStyleLayer,
} from './maptilerPlatform';
