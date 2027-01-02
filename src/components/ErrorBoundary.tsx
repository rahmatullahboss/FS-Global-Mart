import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[storefront] Uncaught render error:', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[#F4F6F8] flex items-center justify-center p-4 text-[#11222B]">
        <div className="w-full max-w-md rounded-2xl bg-white border border-[#E4EBF0] p-6 sm:p-8 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#E6F4F7] text-[#06718B] flex items-center justify-center font-display font-bold text-lg">
            FS
          </div>
          <h1 className="font-display text-xl font-bold text-[#11222B]">
            Something went wrong
          </h1>
          <p className="text-sm text-[#5A6D78]">
            We ran into an unexpected display issue. Your cart and session are safe — reload the
            page or return to the homepage to continue shopping.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2.5 rounded-lg bg-[#06718B] text-white text-sm font-semibold hover:bg-[#055A70]"
            >
              Reload Page
            </button>
            <button
              type="button"
              onClick={() => {
                window.location.href = '/';
              }}
              className="px-4 py-2.5 rounded-lg border border-[#D5DFE6] bg-white text-[#11222B] text-sm font-semibold hover:bg-[#F4F6F8]"
            >
              Back to Home
            </button>
          </div>
        </div>
      </div>
    );
  }
}
