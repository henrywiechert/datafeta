// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useEffect } from 'react';
import ChartErrorMessage from './ChartErrorMessage';

interface ChartErrorBoundaryProps {
  children: React.ReactNode;
  /** Called after the message is shown, and again when the callback changes while it is. */
  onErrorShown?: () => void;
}

/**
 * Keeps a chart that throws while React renders it from taking the app down.
 * Tries again as soon as it gets other children.
 */
class ChartErrorBoundary extends React.Component<ChartErrorBoundaryProps, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidUpdate(prevProps: ChartErrorBoundaryProps, prevState: { error: Error | null }) {
    // Not in the update that failed: its children are new, too.
    if (prevState.error && this.state.error && prevProps.children !== this.props.children) {
      this.setState({ error: null });
    }
  }

  render() {
    const { error } = this.state;
    return error ? <ShownError detail={error.message} onShown={this.props.onErrorShown} /> : this.props.children;
  }
}

// An effect and not componentDidCatch, which runs before the layout effects of
// the components above, where the tracking of a new chart's drawing starts.
const ShownError: React.FC<{ detail: string; onShown?: () => void }> = ({ detail, onShown }) => {
  useEffect(() => {
    onShown?.();
  }, [onShown]);
  return <ChartErrorMessage detail={detail} />;
};

export default ChartErrorBoundary;
