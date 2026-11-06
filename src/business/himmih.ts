import { safeExternalHref } from '../lib/safeUrl';

/** The HIMMIH address next to this Business host (business.immitrip.com → immitrip.com). */
export function himmihOrigin(): string {
  const { protocol, host } = window.location;
  return host.startsWith('business.') ? `${protocol}//${host.slice('business.'.length)}` : 'https://immitrip.com';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A member's HIMMIH profile, or undefined for anything that is not a user id. */
export function himmihProfileHref(userId: string | null | undefined): string | undefined {
  return userId && UUID.test(userId) ? safeExternalHref(`${himmihOrigin()}/profile/${userId}`) : undefined;
}

/** The conversation with HIMMIH support on immitrip.com, where a bank transfer's proof is sent. */
export function himmihSupportHref(): string | undefined {
  return safeExternalHref(`${himmihOrigin()}/messages?type=admin`);
}

/** A HIMMIH conversation with that member (immitrip.com/messages). */
export function himmihMessageHref(userId: string | null | undefined): string | undefined {
  return userId && UUID.test(userId) ? safeExternalHref(`${himmihOrigin()}/messages?type=user&id=${userId}`) : undefined;
}
