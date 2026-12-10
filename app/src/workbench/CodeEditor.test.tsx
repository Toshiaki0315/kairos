// @vitest-environment jsdom
import { EditorView } from '@codemirror/view';
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CodeEditor } from './CodeEditor';

const content = () => screen.getByRole('textbox', { name: 'コード' });
const view = () => EditorView.findFromDOM(content())!;
const text = () => view().state.doc.toString();

describe('CodeEditor', () => {
  it('shows the code it is given, labelled for assistive technology', () => {
    render(<CodeEditor label="コード" value={'print("hi")\n'} onChange={() => {}} />);

    expect(text()).toBe('print("hi")\n');
    expect(content()).toHaveAttribute('aria-label', 'コード');
  });

  it('reports what is typed', () => {
    const onChange = vi.fn();
    render(<CodeEditor label="コード" value="x = 1" onChange={onChange} />);

    act(() => view().dispatch({ changes: { from: 5, insert: '0' } }));

    expect(onChange).toHaveBeenCalledExactlyOnceWith('x = 10');
  });

  it('takes a new value from outside, such as a template, without reporting it as typed', () => {
    const onChange = vi.fn();
    const { rerender } = render(<CodeEditor label="コード" value="old" onChange={onChange} />);

    rerender(<CodeEditor label="コード" value="new code" onChange={onChange} />);

    expect(text()).toBe('new code');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps the editor and its cursor when the value it reported comes back', () => {
    let value = 'x = 1';
    const onChange = vi.fn((next: string) => (value = next));
    const { rerender } = render(<CodeEditor label="コード" value={value} onChange={onChange} />);
    const before = view();

    act(() => before.dispatch({ changes: { from: 5, insert: '0' }, selection: { anchor: 6 } }));
    rerender(<CodeEditor label="コード" value={value} onChange={onChange} />);

    expect(view()).toBe(before);
    expect(view().state.selection.main.anchor).toBe(6);
  });

  it('cannot be changed while read-only, and can again afterwards', () => {
    const { rerender } = render(<CodeEditor label="コード" value="x" onChange={() => {}} readOnly />);
    expect(view().state.readOnly).toBe(true);
    expect(content()).toHaveAttribute('contenteditable', 'false');

    rerender(<CodeEditor label="コード" value="x" onChange={() => {}} />);
    expect(view().state.readOnly).toBe(false);
    expect(content()).toHaveAttribute('contenteditable', 'true');
  });

  it('indents with four spaces, as Python expects', () => {
    render(<CodeEditor label="コード" value="" onChange={() => {}} />);

    expect(view().state.facet(EditorView.contentAttributes)).toBeDefined();
    expect(view().state.tabSize).toBe(4);
  });
});
