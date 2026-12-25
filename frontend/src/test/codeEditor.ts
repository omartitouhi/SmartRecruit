import { EditorView } from '@codemirror/view';
import { act, screen } from '@testing-library/react';

/** jsdom has no layout: a program is typed through the editor itself. */
export async function typeCode(label: string | RegExp, code: string) {
  const view = EditorView.findFromDOM(await screen.findByLabelText(label))!;
  act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: code } }));
}

export async function codeIn(label: string | RegExp) {
  return EditorView.findFromDOM(await screen.findByLabelText(label))!.state.doc.toString();
}
