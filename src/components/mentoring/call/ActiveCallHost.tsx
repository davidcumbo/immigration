import React, { Component, Suspense, lazy, type ReactNode } from 'react';
import { useAuth } from '../../../lib/AuthContext';
import { endCall, useCallState } from '../../../lib/activeCall';
import { loadCallRuntime } from './loadCallRuntime';

const makeRuntime = () => lazy(() => loadCallRuntime().then((module) => ({ default: module.CallRuntime })));
// React keeps a lazy component's failure for good: a failed download gets a fresh one, so the
// next call asks for the chunk again instead of failing at once.
let CallRuntime = makeRuntime();

/** The chunk could not be fetched (offline): the call ends as failed, and its page offers Retry. */
class RuntimeBoundary extends Component<{ bookingId: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    CallRuntime = makeRuntime();
    endCall(this.props.bookingId, 'failed');
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * The call in progress, drawn above every route — App.tsx mounts this once (lib/activeCall.ts):
 * full screen on its session page, a floating window everywhere else. Nothing is downloaded
 * before a call exists or the Join button warmed it, and nothing is drawn for any account but
 * the one the call was made for.
 */
export function ActiveCallHost() {
  const { user } = useAuth();
  const { call } = useCallState();
  if (!call || !user || call.userId !== user.id) return null;
  // A new ready answer is a new call: the key remounts the runtime, which joins afresh.
  const key = `${call.bookingId}:${call.readyAt}`;
  return (
    <RuntimeBoundary key={key} bookingId={call.bookingId}>
      <Suspense fallback={null}>
        <CallRuntime call={call} />
      </Suspense>
    </RuntimeBoundary>
  );
}
