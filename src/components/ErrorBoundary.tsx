import React from 'react';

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

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const raw = error instanceof Error ? error.message : String(error);
    let friendly = raw;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.operationType && parsed.error) {
        friendly = `Ошибка доступа к облаку (${parsed.operationType}): ${parsed.error}`;
      }
    } catch {
      // Plain error string
    }
    return { hasError: true, message: friendly };
  }

  componentDidCatch(error: unknown) {
    console.error('Application ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#F6F5F1] dark:bg-[#0B0B0D] text-[#171717] dark:text-[#EDEDEA]">
          <div className="max-w-md w-full p-6 rounded-xl border border-[#DDD9CE] dark:border-[#27272E] bg-white dark:bg-[#131316] space-y-4">
            <h1 className="font-editorial text-2xl font-semibold">Произошла ошибка</h1>
            <p className="text-sm text-[#5C5952] dark:text-[#A1A1AA] break-words">
              {this.state.message || 'Непредвиденная ошибка интерфейса.'}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] transition-colors"
            >
              Перезагрузить студию
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
