import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../app/providers/I18nProvider';
import { useTheme } from '../../../app/providers/ThemeProvider';
import {
  createGoogleNoncePair,
  GOOGLE_CLIENT_ID,
  loadGoogleIdentityServices,
} from '../../../utils/googleIdentityApi';

export function GoogleAuthButton({
  label,
  mode = 'signin',
  disabled = false,
  onIdToken,
  onFallbackOAuth,
}: {
  label: string;
  mode?: 'signin' | 'signup';
  disabled?: boolean;
  onIdToken: (token: string, rawNonce: string) => void;
  onFallbackOAuth: () => void;
}) {
  const { locale } = useI18n();
  const { resolvedTheme } = useTheme();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const rawNonceRef = useRef<string>('');
  const onIdTokenRef = useRef(onIdToken);
  const [gisState, setGisState] = useState<'loading' | 'ready' | 'fallback'>('loading');

  useEffect(() => {
    onIdTokenRef.current = onIdToken;
  }, [onIdToken]);

  useEffect(() => {
    let active = true;

    void Promise.all([loadGoogleIdentityServices(), createGoogleNoncePair()])
      .then(([gis, { rawNonce, hashedNonce }]) => {
        if (!active || !hostRef.current) return;
        rawNonceRef.current = rawNonce;

        gis.initialize({
          client_id: GOOGLE_CLIENT_ID,
          nonce: hashedNonce,
          ux_mode: 'popup',
          context: mode === 'signup' ? 'signup' : 'signin',
          auto_select: false,
          cancel_on_tap_outside: true,
          callback: (response) => {
            if (response.credential) {
              onIdTokenRef.current(response.credential, rawNonceRef.current);
            }
          },
        });

        hostRef.current.innerHTML = '';
        const measured = Math.round(hostRef.current.getBoundingClientRect().width || 320);
        const buttonWidth = Math.min(400, Math.max(240, measured));

        gis.renderButton(hostRef.current, {
          type: 'standard',
          theme: resolvedTheme === 'dark' ? 'filled_black' : 'outline',
          size: 'large',
          text: mode === 'signup' ? 'signup_with' : 'continue_with',
          shape: 'rectangular',
          logo_alignment: 'center',
          width: buttonWidth,
          locale,
        });

        setGisState('ready');
      })
      .catch(() => {
        if (active) setGisState('fallback');
      });

    return () => {
      active = false;
    };
  }, [locale, mode, resolvedTheme]);

  if (gisState === 'fallback') {
    return (
      <button
        type="button"
        className="ui-btn ui-btn--secondary ui-btn--lg"
        disabled={disabled}
        onClick={onFallbackOAuth}
        style={{
          width: '100%',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          minHeight: 46,
          fontWeight: 600,
        }}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
          />
          <path
            fill="#FBBC05"
            d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
          />
          <path
            fill="#EA4335"
            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
          />
        </svg>
        <span>{label}</span>
      </button>
    );
  }

  return (
    <div
      style={{
        width: '100%',
        minHeight: 44,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.6 : 1,
        pointerEvents: disabled ? 'none' : 'auto',
      }}
      aria-label={label}
    >
      <div
        ref={hostRef}
        style={{
          width: '100%',
          display: 'flex',
          justifyContent: 'center',
          minHeight: 44,
        }}
      />
    </div>
  );
}

export function AuthDivider({ label }: { label: string }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        marginBlock: 4,
        color: 'var(--text-secondary)',
        fontSize: '0.8125rem',
      }}
      aria-hidden="true"
    >
      <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
      <span>{label}</span>
      <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
    </div>
  );
}
