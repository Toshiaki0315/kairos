import { indentWithTab } from '@codemirror/commands';
import { python } from '@codemirror/lang-python';
import { indentUnit } from '@codemirror/language';
import { Compartment, EditorState } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView, keymap } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useEffectEvent, useRef } from 'react';

export interface CodeEditorProps {
  /** Accessible name of the editing area. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
}

const INDENT = '    ';

const locked = (readOnly: boolean) => [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)];

/** A Python editor (CodeMirror): syntax colours, automatic indentation, and Tab to indent. */
export function CodeEditor({ label, value, onChange, readOnly = false }: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const lock = useRef(new Compartment());
  const report = useEffectEvent((next: string) => {
    // A value put in from outside (a template) is not something the user typed.
    if (next !== value) onChange(next);
  });

  // The editor is made once; later values and the lock are sent to it below.
  const initial = useRef({ label, value, readOnly });
  useEffect(() => {
    const created = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initial.current.value,
        extensions: [
          basicSetup,
          python(),
          oneDark,
          indentUnit.of(INDENT),
          EditorState.tabSize.of(INDENT.length),
          keymap.of([indentWithTab]),
          EditorView.contentAttributes.of({ 'aria-label': initial.current.label }),
          lock.current.of(locked(initial.current.readOnly)),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) report(update.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = created;
    return () => {
      created.destroy();
      view.current = null;
    };
  }, []);

  useEffect(() => {
    const current = view.current;
    if (!current || current.state.doc.toString() === value) return;
    current.dispatch({ changes: { from: 0, to: current.state.doc.length, insert: value } });
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({ effects: lock.current.reconfigure(locked(readOnly)) });
  }, [readOnly]);

  return <div className="code-editor" ref={host} />;
}
