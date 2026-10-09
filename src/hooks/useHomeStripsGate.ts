import { useEffect, useState, useSyncExternalStore } from 'react';
import {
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
 * are already seeded, and while the answer is on its way it waits — at most `deadlineMs`, after
 * which it asks on its own, so a slow or hung aggregator can never leave it empty. It asks at once
 * when the aggregator answered "off" (404) or failed, or when the feed did not ask it at all.
 * The decision itself is lib/homeAggregatorClient.ts homeStripsVerdict.
 *
 * The deadline belongs to one first page (its epoch): a later first page (pull to refresh, a head
 * check) that starts while the strip is mounted waits again, for its own answer.
 */
export function useHomeStripsGate(deadlineMs: number = HOME_STRIPS_WAIT_MS): HomeStripsGate {
  const answer = useSyncExternalStore(subscribeHomeFirstPage, homeFirstPageAnswer, homeFirstPageAnswer);
  const verdict = homeStripsVerdict();
  const [lapsedEpoch, setLapsedEpoch] = useState<number | null>(null);

  useEffect(() => {
    if (verdict !== 'wait') return;
    const epoch = answer.epoch;
    const timer = setTimeout(() => setLapsedEpoch(epoch), deadlineMs);
    return () => clearTimeout(timer);
  }, [answer.epoch, deadlineMs, verdict]);

  const lapsed = verdict === 'wait' && lapsedEpoch === answer.epoch;
  return { mayFetch: verdict === 'fetch' || lapsed, waiting: verdict === 'wait' && !lapsed };
}
