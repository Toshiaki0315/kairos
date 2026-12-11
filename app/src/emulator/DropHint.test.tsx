// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DropHint } from './DropHint';

const files = { dataTransfer: { types: ['Files'] } };
const hint = () => screen.queryByText('ここに落とすと組み合わせを開きます');

describe('DropHint', () => {
  it('says a file can be dropped while one is dragged over the window', () => {
    render(<DropHint />);
    expect(hint()).not.toBeInTheDocument();

    fireEvent.dragEnter(window, files);
    expect(hint()).toBeInTheDocument();

    fireEvent.drop(window, files);
    expect(hint()).not.toBeInTheDocument();
  });

  it('stays while the file moves from one part of the window to another, and goes once it leaves', () => {
    render(<DropHint />);

    fireEvent.dragEnter(window, files);
    fireEvent.dragEnter(window, files);
    fireEvent.dragLeave(window, files);
    expect(hint()).toBeInTheDocument();

    fireEvent.dragLeave(window, files);
    expect(hint()).not.toBeInTheDocument();
  });

  it('says nothing for a drag that carries no file, such as selected text', () => {
    render(<DropHint />);

    fireEvent.dragEnter(window, { dataTransfer: { types: ['text/plain'] } });
    expect(hint()).not.toBeInTheDocument();
  });

  it('goes when the drag is given up', () => {
    render(<DropHint />);

    fireEvent.dragEnter(window, files);
    fireEvent.dragEnd(window, files);
    expect(hint()).not.toBeInTheDocument();
  });
});
