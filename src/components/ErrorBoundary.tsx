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
    console.error('Ошибка приложения:', error, info);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] bg-bg text-text flex flex-col items-center justify-center gap-4 px-6 text-center">
          <h1 className="text-xl font-bold">Что-то пошло не так</h1>
          <p className="text-sm text-muted max-w-xs">
            Приложение столкнулось с ошибкой. Попробуй перезагрузить страницу — данные сохранены.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[44px] px-5 rounded-xl bg-accent text-accent-fg font-semibold"
          >
            Перезагрузить
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}