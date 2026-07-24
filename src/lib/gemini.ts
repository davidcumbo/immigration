// Client-side translation is now handled via external Google Translate to save resources and improve performance.
export async function translateText(text: string, _targetLanguage: string): Promise<string> {
  // Graceful fallback: return original text as translation is now external
  return text;
}
