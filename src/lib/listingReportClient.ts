import { freshAccessToken } from './freshAccessToken';
import { platformUrl } from './platform';

export async function reportListing(
  targetType: 'product' | 'accommodation',
  targetId: string,
  reason: 'paid_not_received' | 'suspicious',
): Promise<boolean> {
  const token = await freshAccessToken();
  if (!token) return false;
  try {
    const response = await fetch(platformUrl('/api/trust/listing-report'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetType, targetId, reason }),
    });
    return response.ok;
  } catch {
    return false;
  }
}
