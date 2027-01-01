import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
  onReset?: () => void;
}
interface State {
  error: Error | null;
}

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error is shown in the recovery UI.
  }

  private reload = () => {
    this.setState({ error: null });
    if (this.props.onReset) this.props.onReset();
    else window.location.reload();
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div
        role="alert"
        style={{
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
          background: '#0b0b0b',
          color: '#deddd9',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        }}
      >
        <div style={{ maxWidth: 460, textAlign: 'center' }}>
          <h1 style={{ fontFamily: 'Georgia, serif', fontSize: 26, fontWeight: 400, margin: '0 0 12px' }}>
            Something went wrong
          </h1>
          <p style={{ color: '#a6a59f', lineHeight: 1.6, margin: '0 0 10px' }}>
            Your unsaved drafts are kept in local storage.
          </p>
          {error.message && (
            <p style={{ color: '#d39d87', fontSize: 12, lineHeight: 1.5, margin: '0 0 20px', overflowWrap: 'anywhere' }}>
              {error.message}
            </p>
          )}
          <button type="button" className="primary-button" onClick={this.reload}>
            Reload Inkdive
          </button>
        </div>
      </div>
    );
  }
}
