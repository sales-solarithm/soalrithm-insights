'use client';

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface TabErrorBoundaryProps {
  tabName?: string;
  resetKey?: string | number;
  children: React.ReactNode;
}

interface TabErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export default class TabErrorBoundary extends React.Component<
  TabErrorBoundaryProps,
  TabErrorBoundaryState
> {
  constructor(props: TabErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): TabErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.'
    };
  }

  componentDidUpdate(prevProps: TabErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`[TabErrorBoundary:${this.props.tabName || 'Tab'}]`, error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="my-6 rounded-xl border border-rose-500/30 bg-rose-500/10 p-6 text-center">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-rose-500/20 text-rose-400">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h3 className="text-sm font-bold text-gray-900 dark:text-white">
            Unable to render {this.props.tabName || 'this section'}
          </h3>
          <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">
            {this.state.errorMessage}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, errorMessage: '' })}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-black hover:bg-[#c49f2c] transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Retry View</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
