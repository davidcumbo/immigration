/**
 * Client for the cached business-suggestions Worker route (`GET /api/business/suggestions`,
 * see worker/cache/businessSuggestions.ts).
 *
 * Same in-flight de-duplication as src/lib/profileViewClient.ts, for the same reason: two
 * concurrent renders of the same business page must not become two Worker round trips.
 */

export interface BusinessSuggestionsPayload {
  specialists: Record<string, unknown>[];
  communities: Record<string, unknown>[];
  services: Record<string, unknown>[];
}

const inFlight = new Map<string, Promise<BusinessSuggestionsPayload | null>>();

export function fetchBusinessSuggestions(
  businessId: string,
  accessToken: string,
): Promise<BusinessSuggestionsPayload | null> {
  const dedupeKey = `${businessId}:${accessToken}`;
  const existing = inFlight.get(dedupeKey);
  if (existing) return existing;

  const request = (async (): Promise<BusinessSuggestionsPayload | null> => {
    try {
      const response = await fetch(`/api/business/suggestions?id=${encodeURIComponent(businessId)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok) return null;
      return (await response.json()) as BusinessSuggestionsPayload;
    } catch {
      return null;
    }
  })();

  inFlight.set(dedupeKey, request);
  void request.finally(() => inFlight.delete(dedupeKey));
  return request;
}

/**
 * Reshapes the cached rows into the shape the suggestions strip renders, preserving the two
 * rules the direct client path applied: at most two services per business, and a top-up from
 * the subject business's own services when the strip would otherwise look empty.
 */
export function mapSuggestedServices(
  specialists: Record<string, unknown>[],
  services: Record<string, unknown>[],
  ownProfile?: { id: string; name?: string; avatar?: string; services?: any[] },
): any[] {
  const businessById = new Map(specialists.map((b: any) => [b.id, b]));
  const takenPerBusiness = new Map<string, number>();
  const result: any[] = [];

  for (const service of services as any[]) {
    const taken = takenPerBusiness.get(service.business_id) || 0;
    if (taken >= 2) continue;
    takenPerBusiness.set(service.business_id, taken + 1);
    const biz: any = businessById.get(service.business_id);
    result.push({
      id: service.id,
      title: service.title,
      price: service.price,
      currency: service.currency || 'EUR',
      duration: service.duration,
      description: service.description,
      businessId: service.business_id,
      businessName: biz?.business_name,
      businessLogo: biz?.logo_url,
    });
  }

  if (result.length < 3 && ownProfile?.services?.length) {
    for (const service of ownProfile.services) {
      if (result.length >= 4) break;
      result.push({
        ...service,
        businessId: ownProfile.id,
        businessName: ownProfile.name,
        businessLogo: ownProfile.avatar,
      });
    }
  }

  return result;
}
