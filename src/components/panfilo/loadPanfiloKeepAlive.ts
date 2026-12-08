/** The keep-alive chunk alone — loads only while a minimised Panfilo.ai chat outlives /my-journey. */
export function loadPanfiloKeepAlive() {
  return import('./PanfiloJourneyKeepAlive');
}