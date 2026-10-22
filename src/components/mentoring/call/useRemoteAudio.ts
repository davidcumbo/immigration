import { useCallback, useEffect, useRef, useState } from 'react';
import type { Meeting } from './callTypes';
import { RemoteAudio } from './remoteAudio';

/** Every sound the other party sends: their microphone, and a shared tab's audio. */
function wantedTracks(meeting: Meeting): Map<string, MediaStreamTrack> {
  const wanted = new Map<string, MediaStreamTrack>();
  for (const participant of meeting.participants.joined.toArray()) {
    if (participant.audioEnabled && participant.audioTrack) wanted.set(`audio-${participant.id}`, participant.audioTrack);
    const screenAudio = participant.screenShareEnabled ? participant.screenShareTracks?.audio : undefined;
    if (screenAudio) wanted.set(`screen-${participant.id}`, screenAudio);
  }
  return wanted;
}

/**
 * Plays the call for as long as the meeting lives — full screen or minimised alike, since the
 * player belongs to the runtime, not to either view. `blocked` is the browser refusing to start
 * sound without a gesture; `resume` is that gesture.
 */
export function useRemoteAudio(meeting: Meeting | null): { blocked: boolean; resume: () => void } {
  const [blocked, setBlocked] = useState(false);
  const playerRef = useRef<RemoteAudio | null>(null);

  useEffect(() => {
    if (!meeting) return undefined;
    const player = new RemoteAudio(document.createElement('audio'), new MediaStream(), () => setBlocked(true));
    playerRef.current = player;
    const sync = () => player.sync(wantedTracks(meeting));
    const onDevice = ({ device }: { device: MediaDeviceInfo }) => {
      if (device.kind === 'audiooutput') player.setOutput(device.deviceId);
    };
    const joined = meeting.participants.joined;
    joined.on('participantJoined', sync);
    joined.on('participantLeft', sync);
    joined.on('participantsUpdate', sync);
    joined.on('audioUpdate', sync);
    joined.on('screenShareUpdate', sync);
    meeting.self.on('deviceUpdate', onDevice);
    const speaker = meeting.self.getCurrentDevices().speaker;
    if (speaker) player.setOutput(speaker.deviceId);
    sync();
    return () => {
      joined.removeListener('participantJoined', sync);
      joined.removeListener('participantLeft', sync);
      joined.removeListener('participantsUpdate', sync);
      joined.removeListener('audioUpdate', sync);
      joined.removeListener('screenShareUpdate', sync);
      meeting.self.removeListener('deviceUpdate', onDevice);
      player.destroy();
      playerRef.current = null;
    };
  }, [meeting]);

  const resume = useCallback(() => {
    setBlocked(false);
    void playerRef.current?.play();
  }, []);

  return { blocked, resume };
}
