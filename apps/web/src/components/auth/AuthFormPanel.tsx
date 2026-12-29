import { loginSchema, registerSchema } from '@battery-teardown/shared';
import { useState } from 'react';

import { ApiClientError } from '../../api/batteries';
import { useAuth } from '../../context/useAuth';

interface AuthFormPanelProps {
  onAuthenticated?: () => void;
}

type AuthMode = 'login' | 'register';

interface FieldErrors {
  email?: string;
  displayName?: string;
  password?: string;
  invitationToken?: string;
}

export function AuthFormPanel({ onAuthenticated }: AuthFormPanelProps) {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [invitationToken, setInvitationToken] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setFieldErrors({});
    setSubmitError(null);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);

    const trimmedToken = invitationToken.trim();
    const registerPayload = {
      email,
      displayName,
      password,
      ...(trimmedToken ? { invitationToken: trimmedToken } : {}),
    };

    const parsed =
      mode === 'login'
        ? loginSchema.safeParse({ email, password })
        : registerSchema.safeParse(registerPayload);

    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof FieldErrors | undefined;
        if (key && !nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      if (mode === 'login') {
        await login({ email, password });
      } else {
        await register(registerPayload);
      }
      setPassword('');
      setInvitationToken('');
      onAuthenticated?.();
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.details.length > 0) {
          const apiErrors: FieldErrors = {};
          for (const detail of error.details) {
            const key = detail.field as keyof FieldErrors | undefined;
            if (key && !apiErrors[key]) {
              apiErrors[key] = detail.message;
            }
          }
          setFieldErrors(apiErrors);
        }
        setSubmitError(error.message);
      } else {
        setSubmitError('Authentication request failed. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="purple-tabs-section auth-panel-wrap">
      <div role="tablist" aria-label="Authentication mode" className="purple-tablist">
        <button
          id="auth-tab-login"
          type="button"
          role="tab"
          className="purple-tab"
          aria-selected={mode === 'login'}
          aria-controls="auth-form-panel"
          onClick={() => switchMode('login')}
        >
          Sign in
        </button>
        <button
          id="auth-tab-register"
          type="button"
          role="tab"
          className="purple-tab"
          aria-selected={mode === 'register'}
          aria-controls="auth-form-panel"
          onClick={() => switchMode('register')}
        >
          Create account
        </button>
      </div>

      <div
        id="auth-form-panel"
        role="tabpanel"
        aria-labelledby={mode === 'login' ? 'auth-tab-login' : 'auth-tab-register'}
        className="purple-tabpanel"
      >
        <form className="stack-4" onSubmit={handleSubmit} noValidate>
          <div className="stack-2">
            <h2 className="type-heading-md">
              {mode === 'login' ? 'Sign in to workspace' : 'Register a new account'}
            </h2>
            <p className="type-small">
              {mode === 'login'
                ? 'Sessions are stored securely using HTTP-only cookies.'
                : 'If you have an organization invitation token, paste it below to join that organization with your assigned roles. Otherwise you join the default DEMO workspace.'}
            </p>
          </div>

          {submitError ? (
            <div role="alert" className="catalogue-alert">
              {submitError}
            </div>
          ) : null}

          {mode === 'register' ? (
            <div className="form-field">
              <label htmlFor="auth-display-name" className="form-label">
                Display name
              </label>
              <input
                id="auth-display-name"
                name="displayName"
                type="text"
                autoComplete="name"
                className="form-input"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                aria-invalid={Boolean(fieldErrors.displayName)}
                aria-describedby={fieldErrors.displayName ? 'auth-err-name' : undefined}
              />
              {fieldErrors.displayName ? (
                <p id="auth-err-name" className="form-error">
                  {fieldErrors.displayName}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="form-field">
            <label htmlFor="auth-email" className="form-label">
              Email address
            </label>
            <input
              id="auth-email"
              name="email"
              type="email"
              autoComplete="email"
              className="form-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? 'auth-err-email' : undefined}
            />
            {fieldErrors.email ? (
              <p id="auth-err-email" className="form-error">
                {fieldErrors.email}
              </p>
            ) : null}
          </div>

          <div className="form-field">
            <label htmlFor="auth-password" className="form-label">
              Password
            </label>
            {mode === 'register' ? (
              <span id="auth-password-hint" className="type-small">
                Use at least 12 characters. Passwords are hashed with Argon2id.
              </span>
            ) : null}
            <input
              id="auth-password"
              name="password"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              className="form-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={
                [
                  mode === 'register' ? 'auth-password-hint' : null,
                  fieldErrors.password ? 'auth-err-password' : null,
                ]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
            />
            {fieldErrors.password ? (
              <p id="auth-err-password" className="form-error">
                {fieldErrors.password}
              </p>
            ) : null}
          </div>

          {mode === 'register' ? (
            <div className="form-field">
              <label htmlFor="auth-invite-token" className="form-label">
                Organization invitation token (optional)
              </label>
              <input
                id="auth-invite-token"
                name="invitationToken"
                type="text"
                autoComplete="off"
                className="form-input"
                placeholder="Paste invitation token if invited to a specific organization"
                value={invitationToken}
                onChange={(e) => setInvitationToken(e.target.value)}
                aria-invalid={Boolean(fieldErrors.invitationToken)}
                aria-describedby={fieldErrors.invitationToken ? 'auth-err-token' : undefined}
              />
              {fieldErrors.invitationToken ? (
                <p id="auth-err-token" className="form-error">
                  {fieldErrors.invitationToken}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="form-actions">
            <button type="submit" className="btn-3d btn-3d--primary" disabled={isSubmitting}>
              {isSubmitting
                ? mode === 'login'
                  ? 'Signing in...'
                  : 'Creating account...'
                : mode === 'login'
                  ? 'Sign in'
                  : 'Create account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
