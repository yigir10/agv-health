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
        <div className="min-h-[100dvh] bg-bg text-text flex flex-col items-center justify-center gap-5 px-6 text-center">
          <div className="logo-mark w-16 h-16 rounded-[22px] flex items-center justify-center text-xl font-extrabold tracking-widest text-accent">
            AGV
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-bold">Что-то пошло не так</h1>
            <p className="text-[15px] text-muted max-w-xs leading-relaxed">
              Приложение столкнулось с ошибкой. Попробуй перезагрузить страницу — данные
              сохранены.
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="btn-primary px-6"
          >
            Перезагрузить
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
