import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  HOME_PAGE_TIMEOUT_MS,
  homeFirstPageAnswer,
  homeStripsVerdict,
  subscribeHomeFirstPage,
} from '../lib/homeAggregatorClient';
import { HOME_STRIPS_WAIT_MS } from '../lib/homeStrips';

export interface HomeStripsGate {
  /** The strip may ask for its own data (the `enabled` of its own queries). */
  mayFetch: boolean;
  /** It is holding for the feed's first answer: draw a skeleton, not "nothing here". */
  waiting: boolean;
}

/**
 * Whether a strip around the Home feed (the stories strip, the Shorts row) may ask for its own
 * data, or should take it from the Home aggregator's answer (hooks/useHomeFeed.ts seedHomeStrips).
 *
 * It never asks while the aggregator is answering for it: with the answer "served" its queries
 * are already seeded, and while a page is on its way it waits for that page — at most
 * `deadlineMs` when nothing is known about the aggregator yet, and as long as the page itself
 * may take (HOME_PAGE_TIMEOUT_MS, from when its request left) when the aggregator is known to
 * serve, since then the page brings everything it would ask for. Either way it then asks on its
 * own: nothing that keeps a page pending — a slow or hung aggregator, or the feed's own requests
 * before it — can leave it empty. It asks at once when the aggregator answered "off" (404) or
 * failed, or when the feed did not ask it at all. The decision itself is
 * lib/homeAggregatorClient.ts homeStripsVerdict.
 *
 * The deadline belongs to one first page (its epoch): a later first page (pull to refresh, a head
 * check) that starts while the strip is mounted waits again, for its own answer.
 */
export function useHomeStripsGate(deadlineMs: number = HOME_STRIPS_WAIT_MS): HomeStripsGate {
  const answer = useSyncExternalStore(subscribeHomeFirstPage, homeFirstPageAnswer, homeFirstPageAnswer);
  const verdict = homeStripsVerdict();
  const waitMs = verdict === 'hold' ? HOME_PAGE_TIMEOUT_MS : verdict === 'wait' ? deadlineMs : null;
  const [lapsedEpoch, setLapsedEpoch] = useState<number | null>(null);
  // A hold counts from the moment the page's request left (lib/homeAggregatorClient.ts
  // homeFirstPageSent), as that request's own timeout does.
  const heldSince = verdict === 'hold' ? answer.at : null;

  useEffect(() => {
    if (waitMs === null) return;
    const epoch = answer.epoch;
    const timer = setTimeout(() => setLapsedEpoch(epoch), waitMs);
    return () => clearTimeout(timer);
  }, [answer.epoch, heldSince, waitMs]);

  const lapsed = waitMs !== null && lapsedEpoch === answer.epoch;
  return {
    mayFetch: verdict === 'fetch' || lapsed,
    waiting: waitMs !== null && !lapsed,
  };
}
