import { Component } from 'react';

export default class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;

    return (
      <main className="app-recovery">
        <h1>Fire Sight ran into a problem</h1>
        <p>Reload Fire Sight to try again.</p>
        <button type="button" onClick={() => window.location.reload()}>Reload</button>{' '}
        <a href={import.meta.env.BASE_URL}>Back to dashboard</a>
      </main>
    );
  }
}
