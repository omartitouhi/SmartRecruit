import { lazy, Suspense } from 'react';
import type { CodeEditorProps } from './CodeMirrorEditor';

const Editor = lazy(() => import('./CodeMirrorEditor'));

/** Éditeur de code (FE-CODE-01). Tab indente : Échap puis Tab en sort, comme l'indique l'aide. */
export function CodeEditor(props: CodeEditorProps) {
  return (
    <div className="code-field">
      <Suspense fallback={<div className="code-editor" role="status" aria-label="Chargement" />}>
        <Editor {...props} />
      </Suspense>
      {!props.readOnly && <span className="field__hint">Échap puis Tab pour quitter l’éditeur au clavier.</span>}
    </div>
  );
}
