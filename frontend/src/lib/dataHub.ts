/** Données échangées directement entre les navigateurs d'un appel, sans passer par le serveur (éditeur partagé). */
export interface DataListener {
  onOpen(peerId: string): void;
  onMessage(peerId: string, bytes: Uint8Array<ArrayBuffer>): void;
  onClose(peerId: string): void;
}

/** Taille que tous les navigateurs acceptent ; au-delà le message part en plusieurs morceaux, dans l'ordre. */
const CHUNK = 16_000;
/** Un participant ne peut pas remplir la mémoire des autres avec un message sans fin. */
const MESSAGE_MAX = 4_000_000;
const MORE = 0;
const LAST = 1;

interface Entry {
  channel: RTCDataChannel;
  parts: Uint8Array[];
  size: number;
}

export class DataHub {
  private entries = new Map<string, Entry>();
  private listener: DataListener | null = null;

  /** Un seul écouteur à la fois ; il apprend aussitôt les canaux déjà ouverts. */
  listen(listener: DataListener) {
    this.listener = listener;
    for (const [id, { channel }] of this.entries) if (channel.readyState === 'open') listener.onOpen(id);
    return () => {
      if (this.listener === listener) this.listener = null;
    };
  }

  /** À appeler avant la première offre, des deux côtés : le canal porte un numéro convenu d'avance. */
  open(peerId: string, pc: RTCPeerConnection) {
    const channel = pc.createDataChannel('code', { negotiated: true, id: 0 });
    channel.binaryType = 'arraybuffer';
    const entry: Entry = { channel, parts: [], size: 0 };
    this.entries.set(peerId, entry);
    channel.onopen = () => this.listener?.onOpen(peerId);
    channel.onmessage = ({ data }) => {
      if (data instanceof ArrayBuffer) this.receive(peerId, entry, new Uint8Array(data));
    };
  }

  close(peerId: string) {
    const entry = this.entries.get(peerId);
    if (!entry) return;
    this.entries.delete(peerId);
    entry.channel.onopen = entry.channel.onmessage = null;
    this.listener?.onClose(peerId);
  }

  /** `to` absent : tous les participants, sauf `except`. */
  send(bytes: Uint8Array, { to, except }: { to?: string; except?: string } = {}) {
    for (const [id, { channel }] of this.entries) {
      if ((to && id !== to) || id === except || channel.readyState !== 'open') continue;
      for (let at = 0; at === 0 || at < bytes.length; at += CHUNK) {
        const part = bytes.subarray(at, at + CHUNK);
        const frame = new Uint8Array(part.length + 1);
        frame[0] = at + CHUNK < bytes.length ? MORE : LAST;
        frame.set(part, 1);
        try {
          channel.send(frame);
        } catch {
          // Closing under us: the peer resynchronises when it comes back.
          break;
        }
      }
    }
  }

  private receive(peerId: string, entry: Entry, frame: Uint8Array) {
    if (!frame.length) return;
    entry.parts.push(frame.subarray(1));
    entry.size += frame.length - 1;
    const tooBig = entry.size > MESSAGE_MAX;
    if (frame[0] !== LAST && !tooBig) return;
    const { parts, size } = entry;
    entry.parts = [];
    entry.size = 0;
    if (tooBig) return;
    const message = new Uint8Array(size);
    let at = 0;
    for (const part of parts) {
      message.set(part, at);
      at += part.length;
    }
    this.listener?.onMessage(peerId, message);
  }
}
