import { ErrorBoundary } from '../components/shared/ErrorBoundary';
import { AuthProvider } from './providers/AuthProvider';
import { I18nProvider } from './providers/I18nProvider';
import { PlatformDemoProvider } from './providers/PlatformDemoContext';
import { ThemeProvider } from './providers/ThemeProvider';
import { AppRouter } from './router/AppRouter';

export function App() {
  return (
    <ThemeProvider>
      <I18nProvider>
        <AuthProvider>
          <PlatformDemoProvider>
            <ErrorBoundary>
              <AppRouter />
            </ErrorBoundary>
          </PlatformDemoProvider>
        </AuthProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}

export default App;
