import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { php } from '@codemirror/lang-php';
import { python } from '@codemirror/lang-python';
import { sql, SQLite } from '@codemirror/lang-sql';
import { bracketMatching, HighlightStyle, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { drawSelection, EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import { useEffect, useRef } from 'react';
import type { CodeLanguage } from '../../types';

/** Doit rester le composant par défaut : chargé à part, l'éditeur ne pèse que sur les pages qui l'affichent. */
const LANGUAGE: Record<CodeLanguage, () => Extension> = {
  PYTHON: () => [python(), indentUnit.of('    ')],
  JAVASCRIPT: () => javascript(),
  PHP: () => php(),
  SQL: () => sql({ dialect: SQLite }),
};

// Colours are variables of code.css: both themes follow without a new editor.
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: 'var(--code-keyword)' },
  { tag: [t.string, t.special(t.string), t.regexp], color: 'var(--code-string)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--code-number)' },
  { tag: [t.comment, t.meta], color: 'var(--code-comment)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.standard(t.name), t.typeName], color: 'var(--code-name)' },
]);

const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--strong)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', fontSize: 'var(--text-sm)', lineHeight: '1.55' },
  '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--faint)', border: 'none' },
  '.cm-activeLine': { backgroundColor: 'var(--hover)' },
  '.cm-cursor': { borderLeftColor: 'var(--strong)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'var(--code-selection)' },
  '.cm-tooltip': { backgroundColor: 'var(--overlay-bg)', color: 'var(--strong)', border: '1px solid var(--line-strong)' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--accent)', color: '#fff' },
});

export interface CodeEditorProps {
  language: CodeLanguage;
  label: string;
  /** Texte de départ, puis texte à afficher s'il change ailleurs (autre langage…). */
  value?: string;
  onChange?: (code: string) => void;
  readOnly?: boolean;
  /** Édition à plusieurs : remplace l'historique local, et `value` est ignoré. */
  shared?: { text: string; extension: Extension };
}

export default function CodeMirrorEditor({ language, label, value = '', onChange, readOnly = false, shared }: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const changed = useRef(onChange);
  changed.current = onChange;
  const parts = useRef({ language: new Compartment(), access: new Compartment() }).current;

  const languageOf = () => LANGUAGE[language]();
  const accessOf = () => [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly), EditorView.contentAttributes.of({ 'aria-label': label })];

  useEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: shared ? shared.text : value,
        extensions: [
          lineNumbers(), drawSelection(), highlightActiveLine(), indentOnInput(), bracketMatching(), closeBrackets(), autocompletion(),
          shared ? shared.extension : history(),
          keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...(shared ? [] : historyKeymap), ...completionKeymap, indentWithTab]),
          syntaxHighlighting(highlight), theme,
          parts.language.of(languageOf()), parts.access.of(accessOf()),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) changed.current?.(update.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = editor;
    return () => editor.destroy();
    // The editor lives as long as its document; the effects below follow the other properties.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared]);

  useEffect(() => {
    view.current?.dispatch({ effects: parts.language.reconfigure(languageOf()) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  useEffect(() => {
    view.current?.dispatch({ effects: parts.access.reconfigure(accessOf()) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly, label]);

  useEffect(() => {
    const editor = view.current;
    if (shared || !editor || editor.state.doc.toString() === value) return;
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
  }, [value, shared]);

  return <div className="code-editor" ref={host} translate="no" />;
}
