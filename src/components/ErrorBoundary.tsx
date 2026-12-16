import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let friendly = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(friendly) as { error?: string; operationType?: string };
      if (parsed && typeof parsed.error === 'string') {
        if (parsed.error.includes('Missing or insufficient permissions')) {
          friendly =
            'Permission denied while accessing cloud audit data. Please confirm your email is verified and try again.';
        } else if (parsed.error.includes('Quota exceeded')) {
          friendly =
            'Daily Firestore free-tier quota was reached. Quota resets tomorrow (midnight Pacific).';
        } else {
          friendly = parsed.error;
        }
      }
    } catch {
      // keep original message
    }
    return { hasError: true, message: friendly };
  }

  componentDidCatch(error: Error) {
    console.error('SOCA ErrorBoundary caught:', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F3F5F8] px-4 py-10 text-[#1E293B] dark:bg-[#0B1220] dark:text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-[#FCFDFE] p-6 text-center space-y-4 dark:border-slate-800 dark:bg-[#131D2E]">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-400">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Something went wrong
            </h1>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              {this.state.message}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, message: '' });
              window.location.reload();
            }}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F2942] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#173A5C] dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400 transition-colors"
          >
            <RotateCcw className="h-4 w-4" />
            Reload SOCA
          </button>
        </div>
      </div>
    );
  }
}
