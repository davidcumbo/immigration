import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { mediaSrc } from '../../lib/platform';
import { cn } from '../../lib/utils';
import type { ProfileVisitProofFace } from '../../lib/profileVisitProof';

/**
 * Tiny vertical stack of Visitas social-proof faces — sits beside the profile "…" control.
 */
export function ProfileVisitProofStack({
  faces,
  className,
}: {
  faces: ProfileVisitProofFace[];
  className?: string;
}) {
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const shown = faces.filter((face) => !failed.has(face.avatarUrl)).slice(0, 8);
  if (shown.length === 0) return null;

  return (
    <div
      className={cn('contact-profile-visit-proof', className)}
      aria-hidden={shown.length === 0}
    >
      {shown.map((face) => (
        <Link
          key={`${face.countryCode}:${face.userId}`}
          to={`/profile/${encodeURIComponent(face.userId)}`}
          className="contact-profile-visit-proof-face"
          title={face.countryCode}
        >
          <img
            src={mediaSrc(face.avatarUrl)}
            alt=""
            width={22}
            height={22}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => {
              setFailed((prev) => {
                const next = new Set(prev);
                next.add(face.avatarUrl);
                return next;
              });
            }}
          />
        </Link>
      ))}
    </div>
  );
}
