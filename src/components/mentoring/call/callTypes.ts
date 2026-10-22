// Types only: erased at build time, so nothing here pulls the SDK into a chunk. CallRuntime.tsx is
// the one module that imports the SDK's code (lib/mentoring.test.ts holds that line).
import type RealtimeKitClient from '@cloudflare/realtimekit';
import type { RTKParticipant, RTKSelf } from '@cloudflare/realtimekit';

export type Meeting = RealtimeKitClient;
export type RemoteParticipant = RTKParticipant;
export type SelfParticipant = RTKSelf;
