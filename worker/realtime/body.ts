/** A bounded JSON body for the hub's internal requests (the objects never call request.json()). */
export async function readBoundedJson(request: Request, maxBytes: number): Promise<unknown> {
  const text = await request.text();
  if (text.length > maxBytes) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
