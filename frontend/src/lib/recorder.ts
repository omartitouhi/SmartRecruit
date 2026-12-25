export const SPEECH_RATE = 16_000;
/** Le serveur accepte 3 minutes ; on s'arrête avant, et 2 min 30 est déjà long pour une réponse. */
export const MAX_ANSWER_SECONDS = 150;

/** WAV PCM 16 bits mono, le format attendu par la transcription. */
export function encodeWav(samples: Float32Array, rate = SPEECH_RATE): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, value: string) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => {
    const s = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  });
  return new Blob([view.buffer], { type: 'audio/wav' });
}

/** Décode l'enregistrement du navigateur (webm, mp4…) et le ramène à 16 kHz mono. */
async function toWav(recording: Blob): Promise<Blob> {
  const context = new OfflineAudioContext(1, 1, SPEECH_RATE);
  // decodeAudioData resamples to the rate of its context.
  const audio = await context.decodeAudioData(await recording.arrayBuffer());
  const length = Math.min(audio.length, MAX_ANSWER_SECONDS * SPEECH_RATE);
  const mixer = new OfflineAudioContext(1, Math.max(1, length), SPEECH_RATE);
  const source = mixer.createBufferSource();
  source.buffer = audio;
  source.connect(mixer.destination);
  source.start();
  return encodeWav((await mixer.startRendering()).getChannelData(0));
}

export interface Recording {
  /** Termine l'enregistrement et rend le WAV. */
  stop(): Promise<Blob>;
  /** Son d'origine, compressé par le navigateur ; complet une fois `stop` résolu. */
  original(): Blob;
  cancel(): void;
}

export function record(track: MediaStreamTrack): Recording {
  // 32 kbit/s is plenty for a voice, and keeps two minutes and a half under 1 MB.
  const recorder = new MediaRecorder(new MediaStream([track]), { audioBitsPerSecond: 32_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = ({ data }) => void (data.size && chunks.push(data));
  recorder.start();
  const original = () => new Blob(chunks, { type: recorder.mimeType });
  return {
    original,
    stop: () =>
      new Promise((resolve, reject) => {
        const finish = () => toWav(original()).then(resolve, reject);
        // The device may have been unplugged: the recorder has then already stopped by itself.
        if (recorder.state === 'inactive') return void finish();
        recorder.onstop = finish;
        recorder.stop();
      }),
    cancel: () => {
      if (recorder.state !== 'inactive') recorder.stop();
    },
  };
}

const FRAME_WIDTH = 640;

/** Une image de la webcam, en JPEG base64 sans préfixe ; null si rien ne s'affiche. */
export function captureFrame(video: HTMLVideoElement | null): string | null {
  if (!video?.videoWidth) return null;
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(FRAME_WIDTH, video.videoWidth);
  canvas.height = Math.round((canvas.width * video.videoHeight) / video.videoWidth);
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.75).split(',')[1] || null;
}
