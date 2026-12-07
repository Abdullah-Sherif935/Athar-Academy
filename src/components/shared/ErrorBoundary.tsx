import { AlertTriangle, Home, RotateCw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

function detectLocale(): 'ar' | 'en' {
  if (typeof document !== 'undefined' && document.documentElement.lang === 'en') {
    return 'en';
  }
  try {
    const stored = window.localStorage.getItem('athar-locale');
    if (stored === 'en' || stored === 'ar') return stored;
  } catch {
    // ignore storage access errors
  }
  return 'ar';
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an unhandled error:', error, errorInfo);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleGoHome = () => {
    this.setState({ hasError: false });
    window.location.assign('/');
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.fallback) {
      return this.props.fallback;
    }

    const isAr = detectLocale() === 'ar';

    return (
      <div className="auth-page" dir={isAr ? 'rtl' : 'ltr'}>
        <div className="container">
          <div className="ui-card auth-card" style={{ maxWidth: 520, marginInline: 'auto' }}>
            <div className="auth-card__brand">
              <AlertTriangle size={40} style={{ color: 'var(--error)' }} aria-hidden="true" />
              <h1 className="text-h2">
                {isAr ? 'حدث خطأ غير متوقع' : 'Something went wrong'}
              </h1>
              <p className="text-body" style={{ color: 'var(--text-secondary)' }}>
                {isAr
                  ? 'نعتذر عن هذا الخلل التقني. يمكنك إعادة تحميل الصفحة أو العودة إلى الصفحة الرئيسية.'
                  : 'We apologize for the inconvenience. You can reload the page or return to the home page.'}
              </p>
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="ui-btn ui-btn--primary ui-btn--md"
                onClick={this.handleReload}
              >
                <RotateCw size={16} aria-hidden="true" />
                <span>{isAr ? 'إعادة تحميل الصفحة' : 'Reload Page'}</span>
              </button>
              <button
                type="button"
                className="ui-btn ui-btn--secondary ui-btn--md"
                onClick={this.handleGoHome}
              >
                <Home size={16} aria-hidden="true" />
                <span>{isAr ? 'الصفحة الرئيسية' : 'Back to Home'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
