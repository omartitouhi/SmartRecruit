import { keymap } from '@codemirror/view';
import { useEffect, useMemo, useState } from 'react';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import * as Y from 'yjs';
import { interviewRoomApi } from '../../api/interviewRoom';
import { CODE_EXTENSION, CODE_LANGUAGE_LABEL, CODE_LANGUAGES, INPUT_HELP, RUN_STATUS_LABEL } from '../../lib/code';
import type { DataHub } from '../../lib/dataHub';
import { downloadBlob } from '../../lib/download';
import { toUiError } from '../../lib/errors';
import { PairSession, type PairView } from '../../lib/pairSession';
import type { CodeLanguage } from '../../types';
import { Button } from '../ui/Button';
import { SelectField, TextAreaField } from '../ui/Field';
import { Alert } from '../ui/States';
import { Tag } from '../ui/Tag';
import { CodeEditor } from './CodeEditor';
import { CodeBlock } from './RunOutcomes';

interface Props {
  applicationId: string;
  peerId: string | undefined;
  name: string;
  hub: DataHub;
  open: boolean;
  /** Un autre participant vient de commencer à coder. */
  onStarted: () => void;
}

/** Éditeur à plusieurs pendant l'entretien (FE-CODE-04). Reste monté : fermer le panneau ne perd rien. */
export default function PairEditor(props: Props) {
  const { hub } = props;
  const [session, setSession] = useState<PairSession | null>(null);
  const [view, setView] = useState<PairView | null>(null);
  useEffect(() => {
    const created = new PairSession(hub, setView);
    setSession(created);
    setView(created.view());
    return () => created.destroy();
  }, [hub]);
  return session && view && <Pair {...props} session={session} view={view} />;
}

function Pair({ applicationId, peerId, name, open, onStarted, session, view }: Props & { session: PairSession; view: PairView }) {
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { language, input, run, started } = view;
  const shared = useMemo(() => {
    const undoManager = new Y.UndoManager(session.text);
    return {
      text: session.text.toString(),
      extension: [yCollab(session.text, session.awareness, { undoManager }), keymap.of(yUndoManagerKeymap)],
    };
  }, [session]);

  useEffect(() => session.setName(name), [session, name]);
  useEffect(() => {
    if (open) session.start();
  }, [session, open]);
  useEffect(() => {
    if (started) onStarted();
    // Only the first time: the panel can then be closed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started]);

  async function launch() {
    if (!peerId) return;
    setRunning(true);
    setError(null);
    try {
      session.setRun(await interviewRoomApi.run(applicationId, peerId, language, session.text.toString(), input), name);
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="pair">
      <div className="pair__bar">
        <SelectField label="Langage" value={language} onChange={(e) => session.setLanguage(e.target.value as CodeLanguage)} options={CODE_LANGUAGES.map((l) => ({ value: l, label: CODE_LANGUAGE_LABEL[l] }))} />
        <Button loading={running} disabled={!peerId} onClick={() => void launch()}>
          Lancer le code
        </Button>
        <Button variant="quiet" onClick={() => downloadBlob(`entretien.${CODE_EXTENSION[language]}`, new Blob([session.text.toString()], { type: 'text/plain' }))}>
          Télécharger le code
        </Button>
      </div>
      <p className="field__hint">Tous les participants écrivent dans le même éditeur. Le code n’est pas enregistré après l’appel. {INPUT_HELP[language]}</p>
      <CodeEditor language={language} label="Code partagé" shared={shared} />
      <details className="own-input">
        <summary>Entrée du programme</summary>
        <TextAreaField label="Entrée partagée" className="textarea textarea--code" rows={3} maxLength={20_000} value={input} onChange={(e) => session.setInput(e.target.value)} />
      </details>
      {error && <Alert tone="error">{error}</Alert>}
      {run && (
        <div role="status" className="stack">
          <p className="run-outcome__head">
            <Tag tone={run.status === 'OK' ? 'green' : 'red'}>{RUN_STATUS_LABEL[run.status]}</Tag>
            <span className="muted">
              {run.durationMs} ms · lancé par <span translate="no">{run.by}</span>
            </span>
          </p>
          <CodeBlock label="Résultat affiché">{run.stdout}</CodeBlock>
          {run.stderr && <CodeBlock label="Erreurs">{run.stderr}</CodeBlock>}
        </div>
      )}
    </div>
  );
}
