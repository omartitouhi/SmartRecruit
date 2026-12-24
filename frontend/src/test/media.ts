import { vi } from 'vitest';

/** jsdom has no camera, microphone or WebRTC: the smallest stand-ins the calls need. */
export class FakeTrack extends EventTarget {
  kind: string;
  enabled = true;
  readyState = 'live';
  contentHint = '';
  constructor(kind: string) {
    super();
    this.kind = kind;
  }
  stop() {
    this.readyState = 'ended';
  }
  getSettings() {
    return { deviceId: `${this.kind}-1` };
  }
}

export class FakeStream {
  tracks: FakeTrack[];
  constructor(tracks: FakeTrack[] = []) {
    this.tracks = [...tracks];
  }
  getTracks() {
    return this.tracks;
  }
  getVideoTracks() {
    return this.tracks.filter((t) => t.kind === 'video');
  }
  addTrack(track: FakeTrack) {
    this.tracks.push(track);
  }
}

export function stubMedia(devices: { getUserMedia?: unknown } = {}) {
  vi.stubGlobal('MediaStream', FakeStream);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  const mediaDevices = Object.assign(new EventTarget(), {
    getUserMedia: vi.fn(async (c: Record<string, unknown>) => new FakeStream([new FakeTrack(c.audio ? 'audio' : 'video')])),
    enumerateDevices: vi.fn(async () => [
      { kind: 'audioinput', deviceId: 'audio-1', label: 'Casque' },
      { kind: 'audioinput', deviceId: 'audio-2', label: 'Micro intégré' },
      { kind: 'videoinput', deviceId: 'video-1', label: 'Webcam' },
    ]),
    getDisplayMedia: vi.fn(async () => new FakeStream([new FakeTrack('video')])),
    ...devices,
  });
  Object.defineProperty(navigator, 'mediaDevices', { value: mediaDevices, configurable: true });
  return mediaDevices;
}
