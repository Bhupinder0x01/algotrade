import { Component } from 'react';
import { Link } from 'react-router-dom';

/**
 * Catches JavaScript errors anywhere in the child component tree,
 * logs them, and displays a fallback UI instead of crashing the app.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    // In production, send this to an error tracking service (Sentry, LogRocket, etc.)
    console.error('[ErrorBoundary] Uncaught error:', error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="error-boundary" role="alert">
          <div className="error-boundary-content">
            <div className="error-boundary-icon" aria-hidden="true">
              <svg viewBox="0 0 48 48" fill="none" width="48" height="48">
                <circle cx="24" cy="24" r="22" stroke="var(--color-danger)" strokeWidth="2" />
                <path d="M24 14v14" stroke="var(--color-danger)" strokeWidth="2.5" strokeLinecap="round" />
                <circle cx="24" cy="34" r="1.5" fill="var(--color-danger)" />
              </svg>
            </div>
            <h2>Something went wrong</h2>
            <p>
              An unexpected error occurred. You can try reloading the page or return to the dashboard.
            </p>
            {import.meta.env.DEV && this.state.error && (
              <pre className="error-boundary-debug">
                {this.state.error.toString()}
              </pre>
            )}
            <div className="error-boundary-actions">
              <button
                className="btn btn-primary"
                onClick={this.handleReset}
                type="button"
              >
                Try again
              </button>
              <Link to="/dashboard" className="btn btn-ghost" onClick={this.handleReset}>
                Go to Dashboard
              </Link>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
