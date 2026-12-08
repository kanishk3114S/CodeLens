import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiError } from '../api';
import { safeNext, useAuth } from '../auth';
import PasswordField from '../components/PasswordField';
import TextField from '../components/TextField';
import AuthLayout from './AuthLayout';
import { emailError } from './validation';

type Errors = Partial<Record<'email' | 'password', string>>;

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const next = safeNext(new URLSearchParams(location.search).get('next'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const check = (): Errors => {
    const found: Errors = {};
    const e = emailError(email);
    if (e) found.email = e;
    if (!password) found.password = 'Enter your password.';
    return found;
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const found = check();
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) return;
    setSubmitting(true);
    try {
      await login({ email: email.trim(), password });
      navigate(next, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.details) {
        setErrors({ email: err.details.email, password: err.details.password });
      }
      setFormError(err instanceof Error ? err.message : 'Could not sign in.');
      setSubmitting(false);
    }
  };

  const registerHref = next === '/workspace' ? '/register' : `/register?next=${encodeURIComponent(next)}`;
  return (
    <AuthLayout
      title="Sign in"
      lead="Pick up where you left off. Your saved sessions are private to your account."
      footer={
        <>
          New to CodeLens? <Link to={registerHref}>Create an account</Link>
        </>
      }
    >
      <form className="auth__form" onSubmit={onSubmit} noValidate>
        {formError && (
          <p className="form-alert" role="alert">
            {formError}
          </p>
        )}
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(v) => {
            setEmail(v);
            if (errors.email) setErrors((e) => ({ ...e, email: undefined }));
          }}
          onBlur={() => email && setErrors((e) => ({ ...e, email: emailError(email) }))}
          error={errors.email}
          disabled={submitting}
          required
          maxLength={254}
        />
        <PasswordField
          label="Password"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(v) => {
            setPassword(v);
            if (errors.password) setErrors((e) => ({ ...e, password: undefined }));
          }}
          error={errors.password}
          disabled={submitting}
        />
        <button className="btn btn--primary auth__submit" type="submit" disabled={submitting}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </AuthLayout>
  );
}
