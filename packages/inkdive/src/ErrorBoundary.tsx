import { Component, Fragment } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import type { Theme } from './editor/layer';
import type { EditorLabels } from './labels';

interface Props {
  theme: Theme;
  labels: EditorLabels;
  children: ReactNode;
}
interface State {
  error: Error | null;
  attempt: number;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, attempt: 0 };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error is already surfaced in the fallback UI.
  }

  render() {
    const { error, attempt } = this.state;
    if (error) {
      const { theme, labels } = this.props;
      return (
        <div className="inkdive ink-embedded" data-theme={theme}>
          <div className="ink-parse-error" role="alert">
            <div>
              <strong>{labels.editorCrashed}</strong>
              {error.message && <p>{error.message}</p>}
              <button
                type="button"
                onClick={() => this.setState(s => ({ error: null, attempt: s.attempt + 1 }))}
              >
                {labels.reloadEditor}
              </button>
            </div>
          </div>
        </div>
      );
    }
    return <Fragment key={attempt}>{this.props.children}</Fragment>;
  }
}
