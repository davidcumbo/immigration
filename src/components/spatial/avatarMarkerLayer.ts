import { Marker, type Map as MapLibreMap } from 'maplibre-gl';
import type { PinMapAvatar } from '../../types/pinMapAvatar';

const MARKER_CLASS = 'himmih-avatar-marker';

export interface AvatarMarkerLayerHandle {
  setAvatars: (avatars: PinMapAvatar[], selfUserId: string | null) => void;
  destroy: () => void;
}

/**
 * DOM avatar markers (same CORS reason as storyMarkerLayer): photo frames with
 * optional speech bubble. The viewer's own marker is draggable — position is
 * written back only when the drag ends (no continuous GPS).
 */
export function attachAvatarLayer(
  map: MapLibreMap,
  opts: {
    onSelect: (userId: string) => void;
    onSelfMoved: (lng: number, lat: number) => void;
  },
): AvatarMarkerLayerHandle {
  const markers = new Map<string, Marker>();

  function buildElement(avatar: PinMapAvatar, isSelf: boolean): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = MARKER_CLASS;
    wrap.dataset.self = isSelf ? '1' : '0';
    wrap.style.setProperty('--avatar-accent', avatar.color || '#1d9bf0');
    wrap.setAttribute('aria-label', avatar.author_name ?? avatar.author_username ?? 'Avatar');

    if (avatar.bubble_text) {
      const bubble = document.createElement('div');
      bubble.className = `${MARKER_CLASS}-bubble`;
      bubble.textContent = avatar.bubble_text.slice(0, 120);
      wrap.appendChild(bubble);
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = `${MARKER_CLASS}-btn`;

    const frame = document.createElement('span');
    frame.className = `${MARKER_CLASS}-frame`;

    if (avatar.author_avatar_url) {
      const image = document.createElement('img');
      image.src = avatar.author_avatar_url;
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.referrerPolicy = 'no-referrer';
      image.addEventListener('error', () => {
        image.remove();
        frame.appendChild(buildFallback(avatar.icon));
      });
      frame.appendChild(image);
    } else {
      frame.appendChild(buildFallback(avatar.icon));
    }

    button.appendChild(frame);
    wrap.appendChild(button);

    button.addEventListener('click', (event) => {
      event.stopPropagation();
      opts.onSelect(avatar.user_id);
    });

    return wrap;
  }

  function buildFallback(icon: string): HTMLElement {
    const span = document.createElement('span');
    span.className = `${MARKER_CLASS}-glyph`;
    span.textContent = glyphFor(icon);
    return span;
  }

  return {
    setAvatars(avatars, selfUserId) {
      const seen = new Set<string>();

      for (const avatar of avatars) {
        seen.add(avatar.user_id);
        const isSelf = !!selfUserId && avatar.user_id === selfUserId;
        const existing = markers.get(avatar.user_id);
        if (existing) {
          existing.setLngLat([avatar.longitude, avatar.latitude]);
          const el = existing.getElement();
          el.style.setProperty('--avatar-accent', avatar.color || '#1d9bf0');
          let bubble = el.querySelector(`.${MARKER_CLASS}-bubble`) as HTMLElement | null;
          if (avatar.bubble_text) {
            if (!bubble) {
              bubble = document.createElement('div');
              bubble.className = `${MARKER_CLASS}-bubble`;
              el.insertBefore(bubble, el.firstChild);
            }
            bubble.textContent = avatar.bubble_text.slice(0, 120);
          } else if (bubble) {
            bubble.remove();
          }
          continue;
        }

        const marker = new Marker({
          element: buildElement(avatar, isSelf),
          anchor: 'bottom',
          draggable: isSelf,
        })
          .setLngLat([avatar.longitude, avatar.latitude])
          .addTo(map);

        if (isSelf) {
          marker.on('dragend', () => {
            const { lng, lat } = marker.getLngLat();
            opts.onSelfMoved(lng, lat);
          });
        }

        markers.set(avatar.user_id, marker);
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

function glyphFor(icon: string): string {
  switch (icon) {
    case 'plane': return 'P';
    case 'bag': return 'B';
    case 'home': return 'H';
    case 'star': return 'S';
    case 'heart': return 'R';
    default: return 'U';
  }
}
