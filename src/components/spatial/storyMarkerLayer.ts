import { Marker, type Map as MapLibreMap } from 'maplibre-gl';
import type { NearbyTurismoStory } from '../../lib/turismoStoriesClient';
import { mediaSrc } from '../../lib/platform';

// Turismo stories as avatar pins, attached to a MapEngine the same way
// pinGlLayer attaches the HIMMIH Pins — same handle shape (setX/destroy), so a
// map view wires either or both with identical code.
//
// Unlike pinGlLayer this uses DOM markers rather than a GL layer, and the
// reason is the avatar itself. Painting a photo into a GL layer means
// `map.addImage`, which reads the pixels back off a canvas — and the avatars
// are served from /media with no `Access-Control-Allow-Origin`, so that read
// throws a SecurityError on a tainted canvas. A plain <img> has no such
// restriction. The volume suits it too: stories are city-scale and capped at
// 200 by the RPC, where pins are dense enough that GPU clustering earns its
// keep.

const MARKER_CLASS = 'himmih-story-marker';

export interface StoryMarkerLayerHandle {
  setStories: (stories: NearbyTurismoStory[]) => void;
  destroy: () => void;
}

export function attachStoryLayer(
  map: MapLibreMap,
  onSelect: (storyId: string) => void
): StoryMarkerLayerHandle {
  const markers = new Map<string, Marker>();

  function buildElement(story: NearbyTurismoStory): HTMLElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = MARKER_CLASS;
    button.setAttribute('aria-label', story.author_name ?? 'Story');

    const frame = document.createElement('span');
    frame.className = `${MARKER_CLASS}-frame`;

    if (story.author_avatar_url) {
      const image = document.createElement('img');
      image.src = mediaSrc(story.author_avatar_url);
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      // Same as the Avatar component: some avatars sit on hosts that reject
      // requests carrying a referrer, and a broken <img> falls back below.
      image.referrerPolicy = 'no-referrer';
      image.addEventListener('error', () => {
        image.remove();
        frame.appendChild(buildFallback());
      });
      frame.appendChild(image);
    } else {
      frame.appendChild(buildFallback());
    }

    button.appendChild(frame);

    // The map owns click/drag; without this a tap on an avatar also pans or
    // hits whatever layer is underneath.
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      onSelect(story.id);
    });

    return button;
  }

  /** Mirrors the Avatar component's fallback — a user glyph, not initials. */
  function buildFallback(): SVGSVGElement {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.5');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('class', `${MARKER_CLASS}-fallback`);

    const body = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    body.setAttribute('d', 'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2');
    const head = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    head.setAttribute('cx', '12');
    head.setAttribute('cy', '7');
    head.setAttribute('r', '4');

    svg.appendChild(body);
    svg.appendChild(head);
    return svg;
  }

  return {
    setStories(stories: NearbyTurismoStory[]) {
      const seen = new Set<string>();

      for (const story of stories) {
        seen.add(story.id);
        const existing = markers.get(story.id);
        if (existing) {
          // Reuse rather than recreate: rebuilding the element on every refetch
          // would restart each avatar's image load and flicker the whole map.
          existing.setLngLat([story.longitude, story.latitude]);
          continue;
        }
        const marker = new Marker({ element: buildElement(story), anchor: 'bottom' })
          .setLngLat([story.longitude, story.latitude])
          .addTo(map);
        markers.set(story.id, marker);
      }

      for (const [id, marker] of markers) {
        if (seen.has(id)) continue;
        marker.remove();
        markers.delete(id);
      }
    },

    destroy() {
      for (const marker of markers.values()) marker.remove();
      markers.clear();
    },
  };
}
