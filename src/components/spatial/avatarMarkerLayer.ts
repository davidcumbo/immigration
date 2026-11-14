import { Marker, type Map as MapLibreMap } from 'maplibre-gl';
import type { PinMapAvatar } from '../../types/pinMapAvatar';

const MARKER_CLASS = 'himmih-avatar-marker';

export interface AvatarMarkerLayerHandle {
  setAvatars: (avatars: PinMapAvatar[], selfUserId: string | null) => void;
  moveSelf: (lng: number, lat: number) => void;
  setWalking: (walking: boolean, facingDeg?: number) => void;
  getPosition: (userId: string) => { lng: number; lat: number } | null;
  destroy: () => void;
}

/**
 * Full-body DOM avatars with human proportions (head, neck, shoulders,
 * torso, arms with hands, hips, thighs, calves, feet). Photos stay on the
 * head as plain <img>. Own marker can be dragged; continuous walk uses
 * moveSelf + setWalking from the analog stick.
 */
export function attachAvatarLayer(
  map: MapLibreMap,
  opts: {
    onSelect: (userId: string, lng: number, lat: number) => void;
    onSelfMoved: (lng: number, lat: number) => void;
  },
): AvatarMarkerLayerHandle {
  const markers = new Map<string, Marker>();
  let selfId: string | null = null;

  function buildElement(avatar: PinMapAvatar, isSelf: boolean): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = MARKER_CLASS;
    wrap.dataset.self = isSelf ? '1' : '0';
    wrap.dataset.walking = '0';
    wrap.style.setProperty('--avatar-accent', avatar.color || '#1d9bf0');
    wrap.style.setProperty('--avatar-facing', '0deg');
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
    button.appendChild(buildBody(avatar));
    wrap.appendChild(button);

    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const { lng, lat } = markers.get(avatar.user_id)?.getLngLat()
        ?? { lng: avatar.longitude, lat: avatar.latitude };
      opts.onSelect(avatar.user_id, lng, lat);
    });

    return wrap;
  }

  function buildBody(avatar: PinMapAvatar): HTMLElement {
    const figure = document.createElement('span');
    figure.className = `${MARKER_CLASS}-figure`;

    const head = document.createElement('span');
    head.className = `${MARKER_CLASS}-head`;
    if (avatar.author_avatar_url) {
      const image = document.createElement('img');
      image.src = avatar.author_avatar_url;
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.referrerPolicy = 'no-referrer';
      image.addEventListener('error', () => {
        image.remove();
        head.appendChild(buildHeadFallback(avatar.icon));
      });
      head.appendChild(image);
    } else {
      head.appendChild(buildHeadFallback(avatar.icon));
    }

    const neck = el(`${MARKER_CLASS}-neck`);
    const shoulders = el(`${MARKER_CLASS}-shoulders`);

    const torsoWrap = el(`${MARKER_CLASS}-torso-wrap`);
    const armL = buildArm('l');
    const armR = buildArm('r');
    const torso = el(`${MARKER_CLASS}-torso`);
    const waist = el(`${MARKER_CLASS}-waist`);
    torso.appendChild(waist);
    torsoWrap.append(armL, torso, armR);

    const hips = el(`${MARKER_CLASS}-hips`);

    const legs = el(`${MARKER_CLASS}-legs`);
    legs.append(buildLeg('l'), buildLeg('r'));

    figure.append(head, neck, shoulders, torsoWrap, hips, legs);
    return figure;
  }

  function buildArm(side: 'l' | 'r'): HTMLElement {
    const arm = el(`${MARKER_CLASS}-arm ${MARKER_CLASS}-arm--${side}`);
    const upper = el(`${MARKER_CLASS}-upper-arm`);
    const forearm = el(`${MARKER_CLASS}-forearm`);
    const hand = el(`${MARKER_CLASS}-hand`);
    arm.append(upper, forearm, hand);
    return arm;
  }

  function buildLeg(side: 'l' | 'r'): HTMLElement {
    const leg = el(`${MARKER_CLASS}-leg ${MARKER_CLASS}-leg--${side}`);
    const thigh = el(`${MARKER_CLASS}-thigh`);
    const calf = el(`${MARKER_CLASS}-calf`);
    const foot = el(`${MARKER_CLASS}-foot`);
    leg.append(thigh, calf, foot);
    return leg;
  }

  function buildHeadFallback(icon: string): HTMLElement {
    const span = document.createElement('span');
    span.className = `${MARKER_CLASS}-glyph`;
    span.textContent = glyphFor(icon);
    return span;
  }

  function selfMarker(): Marker | null {
    if (!selfId) return null;
    return markers.get(selfId) ?? null;
  }

  return {
    setAvatars(avatars, selfUserId) {
      selfId = selfUserId;
      const seen = new Set<string>();

      for (const avatar of avatars) {
        seen.add(avatar.user_id);
        const isSelf = !!selfUserId && avatar.user_id === selfUserId;
        const existing = markers.get(avatar.user_id);
        if (existing) {
          // Stick/walk owns self position while moving — don't snap from poll.
          if (!(isSelf && existing.getElement().dataset.walking === '1')) {
            existing.setLngLat([avatar.longitude, avatar.latitude]);
          }
          const wrap = existing.getElement();
          wrap.style.setProperty('--avatar-accent', avatar.color || '#1d9bf0');
          let bubble = wrap.querySelector(`.${MARKER_CLASS}-bubble`) as HTMLElement | null;
          if (avatar.bubble_text) {
            if (!bubble) {
              bubble = document.createElement('div');
              bubble.className = `${MARKER_CLASS}-bubble`;
              wrap.insertBefore(bubble, wrap.firstChild);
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

    moveSelf(lng, lat) {
      const marker = selfMarker();
      if (!marker) return;
      marker.setLngLat([lng, lat]);
    },

    setWalking(walking, facingDeg = 0) {
      const marker = selfMarker();
      if (!marker) return;
      const elWrap = marker.getElement();
      elWrap.dataset.walking = walking ? '1' : '0';
      elWrap.style.setProperty('--avatar-facing', `${facingDeg}deg`);
      const cadence = walking ? Math.max(0.55, 1.15) : 1;
      elWrap.style.setProperty('--walk-cadence', `${cadence}s`);
    },

    getPosition(userId) {
      const marker = markers.get(userId);
      if (!marker) return null;
      const { lng, lat } = marker.getLngLat();
      return { lng, lat };
    },

    destroy() {
      for (const marker of markers.values()) marker.remove();
      markers.clear();
    },
  };
}

function el(className: string): HTMLElement {
  const node = document.createElement('span');
  node.className = className;
  return node;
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
