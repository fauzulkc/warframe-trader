import React from 'react';

// Keeps one broken page from blanking the whole window: shows the error in place of the view.
export class ViewBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[view crashed]', error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="panel p-6 space-y-3">
        <div className="text-red-300 font-medium">This page hit an error.</div>
        <pre className="text-xs text-zinc-400 whitespace-pre-wrap">{error.stack ?? String(error)}</pre>
        <button className="btn-secondary" onClick={() => this.setState({ error: null })}>
          Try again
        </button>
      </div>
    );
  }
}
