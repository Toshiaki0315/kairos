import { Component, type ReactNode } from 'react';
import { errorMessage } from './emulator/errors';

interface ErrorBoundaryProps {
  /** What the part of the window is called on screen. */
  part: string;
  children: ReactNode;
}

/**
 * Keeps an error in drawing one part of the window to that part. Without one, React takes the
 * whole window away.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, { failure: { message: string } | null }> {
  state: { failure: { message: string } | null } = { failure: null };

  static getDerivedStateFromError(error: unknown) {
    return { failure: { message: errorMessage(error) } };
  }

  render() {
    const { failure } = this.state;
    if (failure === null) return this.props.children;
    return (
      <div role="alert" className="part-failed">
        <p>{this.props.part} を表示できませんでした。ほかの部分はそのまま使えます。</p>
        <p>
          <code>{failure.message}</code>
        </p>
        <button type="button" onClick={() => this.setState({ failure: null })}>
          もう一度表示する
        </button>
      </div>
    );
  }
}
