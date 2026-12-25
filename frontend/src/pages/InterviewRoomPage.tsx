import { lazy, Suspense, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { interviewRoomApi, type RoomInfo } from '../api/interviewRoom';
import { useAuth } from '../auth/context';
import { CallChat } from '../components/domain/CallChat';
import { ChatIcon, CodeIcon, HangUpIcon, NotesIcon, ScreenIcon } from '../components/domain/CallIcons';
import { InterviewEvaluationPanel } from '../components/domain/InterviewEvaluationPanel';
import { InterviewPrepPanel } from '../components/domain/InterviewPrepPanel';
import { CallButton, DeviceSettings, MicCamButtons } from '../components/domain/MediaControls';
import { VideoTile } from '../components/domain/VideoTile';
import { Button, ButtonLink } from '../components/ui/Button';
import { Alert, EmptyState, ErrorState, PageSkeleton } from '../components/ui/States';
import { formatClock, formatDateTimeLong, formatDuration, formatTime, INTERVIEW_TYPE_LABEL } from '../lib/format';
import type { CallState } from '../lib/meshCall';
import { useAsync, useDocumentTitle } from '../lib/useAsync';
import { useLocalMedia, type LocalMedia } from '../lib/useLocalMedia';
import { useMeshCall } from '../lib/useMeshCall';
import { useNow } from '../lib/useNow';
import { useTracksStream } from '../lib/useTracksStream';

/** Chargé à l'entrée dans l'appel seulement. */
const PairEditor = lazy(() => import('../components/code/PairEditor'));

type Ending = Pick<CallState, 'status' | 'error'>;

/** FE-INT-06 — salle de visio d'un entretien : attente et réglages, puis l'appel. Candidat et recruteurs. */
export function InterviewRoomPage() {
  useDocumentTitle('Salle d’entretien');
  const { applicationId = '' } = useParams();
  const { account } = useAuth();
  const info = useAsync(() => interviewRoomApi.info(applicationId), [applicationId]);
  const [phase, setPhase] = useState<'lobby' | 'call'>('lobby');
  const [ending, setEnding] = useState<Ending | null>(null);
  const recruiter = account?.role === 'RECRUITER';
  const back = !recruiter
    ? `/candidate/applications?id=${applicationId}`
    : info.data
      ? `/recruiter/jobs/${info.data.jobId}/candidates?id=${applicationId}`
      : '/recruiter';

  if (info.error) {
    return (
      <div className="page page--doc">
        {info.error.status === 409 ? (
          <EmptyState title="Pas de salle pour cet entretien" action={<ButtonLink to={back}>Voir la candidature</ButtonLink>}>
            {info.error.message}
          </EmptyState>
        ) : (
          <ErrorState error={info.error} onRetry={info.reload} />
        )}
      </div>
    );
  }
  if (!info.data) return <PageSkeleton />;
  if (ending) {
    return <CallEnded ending={ending} room={info.data} recruiter={recruiter} back={back} onReturn={() => setEnding(null)} />;
  }
  return (
    <Room
      room={info.data}
      recruiter={recruiter}
      back={back}
      inCall={phase === 'call'}
      onJoin={() => setPhase('call')}
      onEnd={(end) => {
        setEnding(end);
        setPhase('lobby');
      }}
    />
  );
}

/** Garde la caméra et le micro ouverts en passant de l'attente à l'appel. */
function Room({ room, recruiter, back, inCall, onJoin, onEnd }: {
  room: RoomInfo;
  recruiter: boolean;
  back: string;
  inCall: boolean;
  onJoin: () => void;
  onEnd: (ending: Ending) => void;
}) {
  const media = useLocalMedia();
  return inCall ? (
    <Call room={room} recruiter={recruiter} media={media} onEnd={onEnd} />
  ) : (
    <Lobby room={room} recruiter={recruiter} back={back} media={media} onJoin={onJoin} />
  );
}

const typeLabel = (room: RoomInfo) => (room.type ? INTERVIEW_TYPE_LABEL[room.type] : 'Entretien');

function Lobby({ room, recruiter, back, media, onJoin }: {
  room: RoomInfo;
  recruiter: boolean;
  back: string;
  media: LocalMedia;
  onJoin: () => void;
}) {
  const now = useNow(5000);
  const preview = useTracksStream(media.video);
  const early = now < Date.parse(room.opensAt);
  const over = now >= Date.parse(room.closesAt);
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">{typeLabel(room)}</h1>
          <p className="page-head__text">
            {[recruiter ? room.candidateName : null, room.jobTitle].filter(Boolean).join(' · ')}
          </p>
        </div>
      </header>
      <div className="lobby">
        <div className="lobby__preview">
          <VideoTile
            name="Vous"
            stream={preview}
            showVideo={media.camOn}
            muted
            mirrored
            micOn={media.micOn}
            note={media.ready ? null : 'Ouverture de la caméra…'}
          />
          <div className="call-bar">
            <MicCamButtons media={media} />
          </div>
        </div>
        <section className="panel stack" aria-label="Avant d’entrer">
          <p>
            <span className="cell-strong">{formatDateTimeLong(room.scheduledAt)}</span>
            <span className="muted"> · {formatDuration(room.durationMinutes)}</span>
          </p>
          <DeviceSettings media={media} />
          {over ? (
            <Alert tone="neutral">Cet entretien est terminé, la salle est fermée.</Alert>
          ) : early ? (
            <Alert tone="info">
              La salle ouvre le {formatDateTimeLong(room.opensAt)}. Gardez cette page ouverte : le bouton s’activera tout seul.
            </Alert>
          ) : (
            <p className="muted">
              {recruiter
                ? 'Le candidat vous voit sous le nom de votre entreprise. L’appel n’est pas enregistré.'
                : 'L’appel n’est pas enregistré. Le recruteur est prévenu dès que vous entrez.'}
            </p>
          )}
          <div className="detail-actions">
            <Button size="lg" disabled={early || over || !media.ready} onClick={onJoin}>
              Entrer dans la salle
            </Button>
            <ButtonLink size="lg" variant="ghost" to={back}>
              Voir la candidature
            </ButtonLink>
          </div>
        </section>
      </div>
    </div>
  );
}

type Side = 'chat' | 'code' | 'notes';
const LINK_NOTE = { connecting: 'Connexion…', connected: null, lost: 'Connexion interrompue, reprise en cours…' };
/** Au-delà, la connexion directe est sans doute bloquée par le réseau : on le dit au lieu d'attendre sans fin. */
const STUCK_AFTER_MS = 25_000;

function Call({ room, recruiter, media, onEnd }: {
  room: RoomInfo;
  recruiter: boolean;
  media: LocalMedia;
  onEnd: (ending: Ending) => void;
}) {
  const { state, data, screen, toggleSharing, say, leave } = useMeshCall(room.applicationId, media);
  const [side, setSide] = useState<Side | null>(null);
  const [read, setRead] = useState(0);
  const [codeWaiting, setCodeWaiting] = useState(false);
  const [startedAt] = useState(() => Date.now());
  const now = useNow(1000);
  const mine = useTracksStream(screen ?? media.video);
  const { status, error } = state;

  useEffect(() => {
    if (status !== 'joining' && status !== 'live') onEnd({ status, error });
    // Only the status matters: onEnd is a new function at each render of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  useEffect(() => {
    if (side === 'chat') setRead(state.chat.length);
  }, [side, state.chat.length]);

  useEffect(() => {
    if (side === 'code') setCodeWaiting(false);
  }, [side]);

  const connecting = state.peers.some((p) => p.link === 'connecting');
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    setStuck(false);
    if (!connecting) return;
    const timer = setTimeout(() => setStuck(true), STUCK_AFTER_MS);
    return () => clearTimeout(timer);
  }, [connecting]);

  const toggle = (next: Side) => setSide((open) => (open === next ? null : next));
  const minutesLeft = Math.ceil((Date.parse(state.closesAt ?? room.closesAt) - now) / 60_000);
  const spotlight = state.peers.find((p) => p.sharing);
  const waiting = status === 'joining' ? 'Entrée dans la salle…' : recruiter ? 'Le candidat n’est pas encore là.' : 'Le recruteur n’est pas encore là.';

  return (
    <div className="call">
      <header className="call__head">
        <h1 className="call__title">
          {typeLabel(room)}
          {room.jobTitle && <span className="muted"> · {room.jobTitle}</span>}
        </h1>
        <span className="call__time" role="timer" aria-label="Durée de l’appel">
          {formatClock((now - startedAt) / 1000)}
        </span>
      </header>
      {state.offline && <Alert tone="warning">Le serveur ne répond plus. L’appel continue, nous réessayons.</Alert>}
      {stuck && (
        <Alert tone="warning">
          La connexion directe n’aboutit pas : un réseau d’entreprise ou un VPN la bloque peut-être. Essayez un autre réseau.
        </Alert>
      )}
      {minutesLeft <= 5 && <Alert tone="info">La salle ferme à {formatTime(state.closesAt ?? room.closesAt)}.</Alert>}
      <div className="call__body" data-side={side ?? undefined}>
        <div className="call__stage" data-count={state.peers.length + 1} data-spotlight={spotlight ? true : undefined}>
          {state.peers.length === 0 && (
            <div className="tile tile--empty">
              <p>{waiting}</p>
              {status === 'live' && <p className="muted">Il a reçu une notification.</p>}
            </div>
          )}
          {[...state.peers]
            .sort((a, b) => Number(b.sharing) - Number(a.sharing))
            .map((p) => (
              <VideoTile
                key={p.peerId}
                name={p.displayName}
                stream={p.stream}
                showVideo={p.link === 'connected' && (p.camOn || p.sharing)}
                fit={p.sharing ? 'contain' : 'cover'}
                micOn={p.micOn}
                note={LINK_NOTE[p.link]}
              />
            ))}
          <VideoTile
            name={screen ? 'Vous partagez votre écran' : 'Vous'}
            stream={mine}
            showVideo={screen !== null || media.camOn}
            muted
            mirrored={!screen}
            fit={screen ? 'contain' : 'cover'}
            micOn={media.micOn}
          />
        </div>
        {/* Both panels stay mounted: a half-written evaluation must survive a look at the chat. */}
        <aside className="call__side panel" hidden={side !== 'chat'} aria-label="Discussion">
          <CallChat messages={state.chat} myPeerId={state.me?.peerId} onSend={say} />
        </aside>
        <aside className="call__side panel" hidden={side !== 'code'} aria-label="Éditeur de code">
          <Suspense fallback={null}>
            <PairEditor
              applicationId={room.applicationId}
              peerId={state.me?.peerId}
              name={state.me?.displayName ?? 'Vous'}
              hub={data}
              open={side === 'code'}
              onStarted={() => {
                // Never over a panel in use: a mark on the button is enough there.
                if (side === null) setSide('code');
                else if (side !== 'code') setCodeWaiting(true);
              }}
            />
          </Suspense>
        </aside>
        {recruiter && (
          <aside className="call__side panel" hidden={side !== 'notes'} aria-label="Questions et évaluation">
            <InterviewPrepPanel candidateId={room.candidateId} jobId={room.jobId} candidateName={room.candidateName ?? undefined} />
            <InterviewEvaluationPanel applicationId={room.applicationId} evaluable />
          </aside>
        )}
      </div>
      {media.issue && <DeviceSettings media={media} />}
      <div className="call-bar" role="toolbar" aria-label="Commandes de l’appel">
        <MicCamButtons media={media} />
        {'getDisplayMedia' in (navigator.mediaDevices ?? {}) && (
          <CallButton label={screen ? 'Arrêter le partage' : 'Partager mon écran'} pressed={screen !== null} onClick={() => void toggleSharing()}>
            <ScreenIcon />
          </CallButton>
        )}
        <CallButton label="Discussion" pressed={side === 'chat'} badge={side === 'chat' ? 0 : state.chat.length - read} onClick={() => toggle('chat')}>
          <ChatIcon />
        </CallButton>
        <CallButton label="Éditeur de code" pressed={side === 'code'} badge={codeWaiting ? 1 : 0} onClick={() => toggle('code')}>
          <CodeIcon />
        </CallButton>
        {recruiter && (
          <CallButton label="Questions et évaluation" pressed={side === 'notes'} onClick={() => toggle('notes')}>
            <NotesIcon />
          </CallButton>
        )}
        <CallButton label="Quitter l’appel" tone="danger" onClick={leave}>
          <HangUpIcon />
        </CallButton>
      </div>
    </div>
  );
}

const ENDING_TITLE: Partial<Record<CallState['status'], string>> = {
  left: 'Vous avez quitté l’entretien',
  replaced: 'L’entretien continue dans une autre fenêtre',
  closed: 'La salle est fermée',
  failed: 'Impossible d’entrer dans la salle',
};

function CallEnded({ ending, room, recruiter, back, onReturn }: {
  ending: Ending;
  room: RoomInfo;
  recruiter: boolean;
  back: string;
  onReturn: () => void;
}) {
  return (
    <div className="page page--doc stack">
      <section className="panel stack" aria-labelledby="ended-title">
        <h1 className="panel__title" id="ended-title">
          {ENDING_TITLE[ending.status]}
        </h1>
        {ending.error && <p>{ending.error}</p>}
        {ending.status === 'left' && !recruiter && <p className="muted">Le recruteur vous répondra dans le suivi de votre candidature.</p>}
        <div className="detail-actions">
          <ButtonLink to={back}>Voir la candidature</ButtonLink>
          {ending.status !== 'closed' && (
            <Button variant="ghost" onClick={onReturn}>
              Revenir dans la salle
            </Button>
          )}
        </div>
      </section>
      {recruiter && ending.status === 'left' && (
        <section className="panel">
          <InterviewEvaluationPanel applicationId={room.applicationId} evaluable />
        </section>
      )}
    </div>
  );
}
