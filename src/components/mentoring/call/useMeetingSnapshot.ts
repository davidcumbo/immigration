import { useEffect, useState } from 'react';
import type { Meeting, RemoteParticipant } from './callTypes';

/** What the call screen draws, read from the meeting whenever it says something changed. */
export interface CallSnapshot {
  /** The other party once in the room (a session is one to one), or null while waiting for them. */
  remote: RemoteParticipant | null;
  remoteVideo: boolean;
  remoteAudio: boolean;
  /** The other party's shared screen, when they share one. */
  remoteScreen: MediaStreamTrack | null;
  selfVideo: boolean;
  selfAudio: boolean;
  selfScreen: boolean;
  /** The moment this device entered the room (server clock unknown here: the device's), or null. */
  joinedAt: number | null;
}

const NOTHING: CallSnapshot = {
  remote: null, remoteVideo: false, remoteAudio: false, remoteScreen: null, selfVideo: false, selfAudio: false, selfScreen: false, joinedAt: null,
};

/**
 * Follows the meeting through its own events and re-reads its state on each — never the
 * events' payloads, whose shapes differ between the SDK's maps and participants: a version
 * counter re-renders, and the snapshot is read fresh from the meeting.
 */
export function useMeetingSnapshot(meeting: Meeting | null): CallSnapshot {
  const [, setVersion] = useState(0);
  const [joinedAt, setJoinedAt] = useState<number | null>(null);

  useEffect(() => {
    if (!meeting) return undefined;
    const bump = () => setVersion((version) => version + 1);
    const onJoined = () => {
      setJoinedAt((current) => current ?? Date.now());
      bump();
    };
    const joined = meeting.participants.joined;
    const self = meeting.self;
    joined.on('participantJoined', bump);
    joined.on('participantLeft', bump);
    joined.on('participantsUpdate', bump);
    joined.on('videoUpdate', bump);
    joined.on('audioUpdate', bump);
    joined.on('screenShareUpdate', bump);
    self.on('videoUpdate', bump);
    self.on('audioUpdate', bump);
    self.on('screenShareUpdate', bump);
    self.on('roomJoined', onJoined);
    if (self.roomJoined) onJoined();
    bump();
    return () => {
      joined.removeListener('participantJoined', bump);
      joined.removeListener('participantLeft', bump);
      joined.removeListener('participantsUpdate', bump);
      joined.removeListener('videoUpdate', bump);
      joined.removeListener('audioUpdate', bump);
      joined.removeListener('screenShareUpdate', bump);
      self.removeListener('videoUpdate', bump);
      self.removeListener('audioUpdate', bump);
      self.removeListener('screenShareUpdate', bump);
      self.removeListener('roomJoined', onJoined);
    };
  }, [meeting]);

  if (!meeting) return NOTHING;
  const remote = meeting.participants.joined.toArray()[0] ?? null;
  const screen = remote?.screenShareEnabled ? remote.screenShareTracks?.video ?? null : null;
  return {
    remote,
    remoteVideo: Boolean(remote?.videoEnabled && remote.videoTrack),
    remoteAudio: Boolean(remote?.audioEnabled),
    remoteScreen: screen,
    selfVideo: meeting.self.videoEnabled,
    selfAudio: meeting.self.audioEnabled,
    selfScreen: meeting.self.screenShareEnabled,
    joinedAt,
  };
}
