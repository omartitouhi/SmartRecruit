import type { InterviewRoomApi, MediaState, RoomChatMessage, RoomParticipant } from '../api/interviewRoom';
import { DataHub } from './dataHub';
import { toUiError } from './errors';

/**
 * Appel vidéo d'un entretien (BE-INT-05). Chaque navigateur envoie directement son image et son son aux autres (WebRTC) ;
 * le serveur ne transporte que la mise en relation et la discussion, relevées chaque seconde.
 *
 * Pour chaque paire, seul le participant au plus grand identifiant propose la connexion : deux offres ne se croisent
 * jamais. Micro, caméra et écran changent ensuite par `replaceTrack`, sans renégocier.
 */
export type LinkState = 'connecting' | 'connected' | 'lost';

export interface RemotePeer extends RoomParticipant {
  stream: MediaStream;
  link: LinkState;
}

export interface CallState {
  /** `replaced` : le même compte est entré depuis une autre fenêtre ; `closed` : salle fermée ou entretien annulé. */
  status: 'joining' | 'live' | 'failed' | 'replaced' | 'closed' | 'left';
  peers: RemotePeer[];
  me: RoomParticipant | null;
  chat: RoomChatMessage[];
  closesAt: string | null;
  /** Le serveur ne répond plus ; l'image et le son déjà établis continuent. */
  offline: boolean;
  error: string | null;
}

export const INITIAL_CALL: CallState = {
  status: 'joining', peers: [], me: null, chat: [], closesAt: null, offline: false, error: null,
};

type Kind = 'audio' | 'video';
type SignalBody = { description?: RTCSessionDescriptionInit; candidates?: RTCIceCandidateInit[] };

interface Link {
  pc: RTCPeerConnection;
  stream: MediaStream;
  state: LinkState;
  initiator: boolean;
  /** Reçus et envoyés un par un : une description passe toujours avant ses candidats ICE. */
  inbox: Promise<void>;
  outbox: Promise<void>;
  candidates: RTCIceCandidateInit[];
}

const POLL_MS = 1000;
/** Pendant la mise en relation, attendre une seconde entière à chaque échange se remarquerait. */
const FAST_POLL_MS = 300;
const OFFLINE_AFTER = 3;

export class MeshCall {
  state = INITIAL_CALL;
  private peerId: string | null = null;
  private iceServers: RTCIceServer[] = [];
  private links = new Map<string, Link>();
  private participants: RoomParticipant[] = [];
  private received: number[] = [];
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private syncing = false;
  private stopped = false;
  private tracks: Record<Kind, MediaStreamTrack | null> = { audio: null, video: null };

  private api: InterviewRoomApi;
  private applicationId: string;
  private media: MediaState;
  private onChange: (state: CallState) => void;
  private data: DataHub;

  constructor(api: InterviewRoomApi, applicationId: string, media: MediaState, onChange: (state: CallState) => void, data = new DataHub()) {
    this.api = api;
    this.applicationId = applicationId;
    this.media = media;
    this.onChange = onChange;
    this.data = data;
  }

  async start() {
    try {
      const { peerId, iceServers } = await this.api.join(this.applicationId, this.media);
      this.peerId = peerId;
      this.iceServers = iceServers;
      if (this.stopped) {
        void this.api.leave(this.applicationId, peerId).catch(() => undefined);
        return;
      }
      this.emit({ status: 'live' });
      await this.sync();
    } catch (error) {
      if (!this.stopped) this.end('failed', toUiError(error).message);
    }
  }

  setMedia(media: MediaState) {
    this.media = media;
  }

  setTrack(kind: Kind, track: MediaStreamTrack | null) {
    if (this.tracks[kind] === track) return;
    this.tracks[kind] = track;
    for (const { pc } of this.links.values()) {
      for (const transceiver of pc.getTransceivers()) {
        if (transceiver.receiver.track.kind === kind) void transceiver.sender.replaceTrack(track).catch(() => undefined);
      }
    }
  }

  async say(content: string) {
    if (!this.peerId) return;
    await this.api.chat(this.applicationId, this.peerId, content);
    await this.sync();
  }

  leave() {
    if (this.stopped) return;
    const peerId = this.peerId;
    this.end('left');
    if (peerId) void this.api.leave(this.applicationId, peerId).catch(() => undefined);
  }

  private emit(change: Partial<CallState> = {}) {
    const peers = this.participants.flatMap((p) => {
      const link = this.links.get(p.peerId);
      return link ? [{ ...p, stream: link.stream, link: link.state }] : [];
    });
    this.state = { ...this.state, peers, ...change };
    this.onChange(this.state);
  }

  private end(status: CallState['status'], error: string | null = null) {
    this.stopped = true;
    clearTimeout(this.timer);
    for (const id of [...this.links.keys()]) this.drop(id);
    this.participants = [];
    this.emit({ status, error });
  }

  private async sync() {
    if (this.stopped || this.syncing || !this.peerId) return;
    this.syncing = true;
    clearTimeout(this.timer);
    const acknowledged = this.received;
    try {
      const reply = await this.api.sync(this.applicationId, this.peerId, {
        media: this.media, received: acknowledged, chatCount: this.state.chat.length,
      });
      if (this.stopped) return;
      this.failures = 0;
      this.received = reply.signals.map((s) => s.id);
      this.participants = reply.participants.filter((p) => !p.me);
      this.meet();
      for (const signal of reply.signals) this.receive(signal.from, signal.data);
      this.emit({
        me: reply.participants.find((p) => p.me) ?? this.state.me,
        chat: reply.chat ?? this.state.chat,
        closesAt: reply.closesAt,
        offline: false,
      });
    } catch (error) {
      if (this.stopped) return;
      const { status, message } = toUiError(error);
      if (status === 404) return this.end('replaced');
      if (status === 409 || status === 403 || status === 401) return this.end('closed', message);
      this.failures += 1;
      if (this.failures >= OFFLINE_AFTER) this.emit({ offline: true });
    } finally {
      this.syncing = false;
      if (!this.stopped) {
        const connecting = [...this.links.values()].some((l) => l.state === 'connecting');
        this.timer = setTimeout(() => void this.sync(), connecting && !this.failures ? FAST_POLL_MS : POLL_MS);
      }
    }
  }

  /** Nouveaux venus et départs. */
  private meet() {
    const present = new Set(this.participants.map((p) => p.peerId));
    for (const id of [...this.links.keys()]) if (!present.has(id)) this.drop(id);
    for (const id of present) {
      if (this.links.has(id)) continue;
      const link = this.connect(id);
      if (link.initiator) {
        link.pc.addTransceiver('audio', { direction: 'sendrecv' });
        link.pc.addTransceiver('video', { direction: 'sendrecv' });
        this.queue(link, () => this.offer(id, link));
      }
    }
  }

  private connect(id: string): Link {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const link: Link = {
      pc, stream: new MediaStream(), state: 'connecting', initiator: this.peerId! > id,
      inbox: Promise.resolve(), outbox: Promise.resolve(), candidates: [],
    };
    this.links.set(id, link);
    this.data.open(id, pc);
    pc.ontrack = ({ track }) => {
      link.stream.addTrack(track);
      this.emit();
    };
    pc.onicecandidate = ({ candidate }) => {
      if (!candidate) return;
      link.candidates.push(candidate.toJSON());
      if (link.candidates.length > 1) return;
      this.send(id, link, () => ({ candidates: link.candidates.splice(0) }));
    };
    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === 'connected') link.state = 'connected';
      else if (state === 'disconnected' || state === 'failed') link.state = 'lost';
      if (state === 'failed' && link.initiator) {
        link.state = 'connecting';
        pc.restartIce();
        this.queue(link, () => this.offer(id, link));
      }
      this.emit();
    };
    return link;
  }

  private drop(id: string) {
    const link = this.links.get(id);
    if (!link) return;
    this.links.delete(id);
    this.data.close(id);
    link.pc.ontrack = link.pc.onicecandidate = link.pc.onconnectionstatechange = null;
    link.pc.close();
  }

  private queue(link: Link, step: () => Promise<void>) {
    // A peer that left mid-negotiation closes the connection under us: the next sync removes it.
    link.inbox = link.inbox.then(step).catch(() => undefined);
  }

  private send(id: string, link: Link, body: () => SignalBody) {
    link.outbox = link.outbox
      .then(() => this.api.signal(this.applicationId, this.peerId!, id, JSON.stringify(body())))
      .catch(() => undefined);
  }

  private async offer(id: string, link: Link) {
    await this.attach(link);
    await link.pc.setLocalDescription();
    this.describe(id, link);
  }

  private describe(id: string, link: Link) {
    const description = link.pc.localDescription;
    if (description) this.send(id, link, () => ({ description: { type: description.type, sdp: description.sdp } }));
  }

  private async attach(link: Link) {
    for (const transceiver of link.pc.getTransceivers()) {
      transceiver.direction = 'sendrecv';
      await transceiver.sender.replaceTrack(this.tracks[transceiver.receiver.track.kind as Kind]);
    }
  }

  private receive(from: string, data: string) {
    const link = this.links.get(from);
    if (!link) return;
    this.queue(link, async () => {
      const { description, candidates } = JSON.parse(data) as SignalBody;
      if (description) {
        await link.pc.setRemoteDescription(description);
        if (description.type === 'offer') {
          await this.attach(link);
          await link.pc.setLocalDescription();
          this.describe(from, link);
        }
      }
      for (const candidate of candidates ?? []) await link.pc.addIceCandidate(candidate).catch(() => undefined);
    });
  }
}
