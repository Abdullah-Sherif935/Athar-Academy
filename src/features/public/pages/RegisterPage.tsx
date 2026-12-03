import { AlertCircle, Eye, EyeOff } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getHomeRouteForRole, useAuth } from '../../../app/providers/AuthProvider';
import { useI18n } from '../../../app/providers/I18nProvider';
import { BrandLogo } from '../../../components/brand/BrandLogo';
import { Alert, Button, Card, Input } from '../../../components/ui';
import { AuthDivider, GoogleAuthButton } from '../components/GoogleAuthButton';

interface RegisterErrors {
  fullName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  terms?: string;
  form?: string;
}

export function RegisterPage() {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const {
    signUp,
    signInWithGoogle,
    signInWithGoogleIdToken,
    user,
    primaryRole,
    isLoading,
  } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [errors, setErrors] = useState<RegisterErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get('intent') === 'instructor') {
      try {
        window.sessionStorage.setItem('athar_post_auth_redirect', '/student/become-instructor');
      } catch {
        // ignore
      }
    }
    if (!isLoading && user && primaryRole) {
      let nextRoute = getHomeRouteForRole(primaryRole);
      try {
        const intended = window.sessionStorage.getItem('athar_post_auth_redirect');
        if (intended && primaryRole === 'student') {
          window.sessionStorage.removeItem('athar_post_auth_redirect');
          nextRoute = intended;
        }
      } catch {
        // ignore
      }
      navigate(nextRoute, { replace: true });
    }
  }, [isLoading, navigate, primaryRole, user]);

  const handleGoogleIdToken = async (token: string, rawNonce: string) => {
    setErrors({});
    setSubmitting(true);
    const res = await signInWithGoogleIdToken(token, rawNonce);
    setSubmitting(false);
    if (!res.ok) {
      setErrors({
        form:
          res.error ??
          (locale === 'ar'
            ? 'تعذر التسجيل بحساب Google حاليًا.'
            : 'Unable to sign up with Google right now.'),
      });
      return;
    }
    navigate(getHomeRouteForRole(res.role ?? 'student'), { replace: true });
  };

  const handleGoogleSignUp = async () => {
    setErrors({});
    setSubmitting(true);
    const res = await signInWithGoogle();
    if (!res.ok) {
      setSubmitting(false);
      setErrors({
        form:
          res.error ??
          (locale === 'ar'
            ? 'تعذر التسجيل بحساب Google حاليًا.'
            : 'Unable to sign up with Google right now.'),
      });
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: RegisterErrors = {};

    if (fullName.trim().length < 3) {
      nextErrors.fullName = t('auth.validation.nameRequired');
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = t('auth.validation.emailInvalid');
    }
    if (password.length < 8) {
      nextErrors.password = t('auth.validation.passwordShort');
    }
    if (confirmPassword !== password || !confirmPassword) {
      nextErrors.confirmPassword = t('auth.validation.passwordMismatch');
    }
    if (!acceptedTerms) {
      nextErrors.terms = t('auth.validation.termsRequired');
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    const res = await signUp(fullName, email, password);
    setSubmitting(false);

    if (!res.ok) {
      setErrors({ form: res.error ?? 'Registration failed.' });
      return;
    }

    if (res.needsEmailVerification) {
      setSuccessMsg(
        locale === 'ar'
          ? 'تم إنشاء حسابك بنجاح! يرجى فتح بريدك الإلكتروني وتأكيد الحساب قبل تسجيل الدخول.'
          : 'Account created! Please check your email inbox and confirm your email address before signing in.',
      );
    } else {
      navigate('/student', { replace: true });
    }
  };

  return (
    <section className="auth-page">
      <div className="container">
        <Card className="auth-card">
          <div className="auth-card__brand">
            <BrandLogo variant="icon" size="lg" />
            <div>
              <h1 className="text-h2">{t('auth.register.title')}</h1>
              <p className="text-small" style={{ marginBlockStart: 6 }}>
                {t('auth.register.subtitle')}
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <GoogleAuthButton
              mode="signup"
              label={
                locale === 'ar'
                  ? 'إنشاء حساب طالب عبر Google'
                  : 'Sign up as Student with Google'
              }
              disabled={submitting}
              onIdToken={(token, nonce) => void handleGoogleIdToken(token, nonce)}
              onFallbackOAuth={() => void handleGoogleSignUp()}
            />
            <AuthDivider label={locale === 'ar' ? 'أو بالبريد الإلكتروني' : 'or with email'} />
          </div>

          <form className="modal-form" onSubmit={handleSubmit} noValidate>
            <Input
              label={t('auth.register.fullNameLabel')}
              placeholder={t('auth.register.fullNamePlaceholder')}
              type="text"
              autoComplete="name"
              value={fullName}
              error={errors.fullName}
              onChange={(event) => {
                setFullName(event.target.value);
                if (errors.fullName) setErrors((prev) => ({ ...prev, fullName: undefined }));
              }}
            />

            <Input
              label={t('auth.register.emailLabel')}
              placeholder={t('auth.register.emailPlaceholder')}
              type="email"
              dir="auto"
              autoComplete="email"
              value={email}
              error={errors.email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
              }}
            />

            <div className="password-wrap">
              <Input
                label={t('auth.register.passwordLabel')}
                placeholder={t('auth.register.passwordPlaceholder')}
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                error={errors.password}
                style={{ paddingInlineEnd: 48 }}
                onChange={(event) => {
                  setPassword(event.target.value);
                  if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
                }}
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? t('a11y.hidePassword') : t('a11y.showPassword')}
              >
                {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
              </button>
            </div>

            <Input
              label={t('auth.register.confirmPasswordLabel')}
              placeholder={t('auth.register.confirmPasswordPlaceholder')}
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmPassword}
              error={errors.confirmPassword}
              onChange={(event) => {
                setConfirmPassword(event.target.value);
                if (errors.confirmPassword) {
                  setErrors((prev) => ({ ...prev, confirmPassword: undefined }));
                }
              }}
            />

            <div className="ui-field">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(event) => {
                    setAcceptedTerms(event.target.checked);
                    if (errors.terms) setErrors((prev) => ({ ...prev, terms: undefined }));
                  }}
                />
                <span>{t('auth.register.termsLabel')}</span>
              </label>
              {errors.terms ? (
                <span role="alert" className="ui-field__error">
                  <AlertCircle size={14} aria-hidden="true" />
                  <span>{errors.terms}</span>
                </span>
              ) : null}
            </div>

            {errors.form ? <Alert variant="error" title={errors.form} /> : null}
            {successMsg ? (
                <Alert
                  variant="success"
                  title={
                    locale === 'ar'
                      ? 'تم إنشاء الحساب — بانتظار تأكيد البريد الإلكتروني'
                      : 'Account Created — Email Confirmation Required'
                  }
                >
                  {successMsg}
                </Alert>
              ) : null}

              <Button type="submit" variant="primary" size="lg" disabled={submitting}>
                {submitting
                  ? '...'
                  : locale === 'ar'
                    ? 'إنشاء حساب طالب'
                    : 'Create Student Account'}
              </Button>
            </form>

            <p className="auth-footer-text">
              {t('auth.register.hasAccount')}{' '}
              <Link to="/login">{t('auth.register.loginLink')}</Link>
            </p>
          </Card>
      </div>
    </section>
  );
}
