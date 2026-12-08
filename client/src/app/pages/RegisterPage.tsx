import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiError } from '../api';
import { safeNext, useAuth } from '../auth';
import PasswordField from '../components/PasswordField';
import TextField from '../components/TextField';
import AuthLayout from './AuthLayout';
import { emailError, newPasswordError } from './validation';

type Field = 'name' | 'email' | 'password' | 'confirm';
type Errors = Partial<Record<Field, string>>;

export default function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const next = safeNext(new URLSearchParams(location.search).get('next'));
  const [values, setValues] = useState<Record<Field, string>>({ name: '', email: '', password: '', confirm: '' });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const errorFor = (field: Field, v = values): string | undefined => {
    switch (field) {
      case 'name':
        if (!v.name.trim()) return 'Enter your name.';
        if (v.name.trim().length > 80) return 'Use 80 characters or fewer.';
        return undefined;
      case 'email':
        return emailError(v.email);
      case 'password':
        return newPasswordError(v.password);
      case 'confirm':
        if (!v.confirm) return 'Repeat your password.';
        return v.confirm !== v.password ? 'The passwords do not match.' : undefined;
    }
  };

  const set = (field: Field) => (value: string) => {
    setValues((v) => ({ ...v, [field]: value }));
    if (errors[field]) setErrors((e) => ({ ...e, [field]: undefined }));
  };
  const blur = (field: Field) => () => {
    if (values[field]) setErrors((e) => ({ ...e, [field]: errorFor(field) }));
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const found: Errors = {};
    (['name', 'email', 'password', 'confirm'] as Field[]).forEach((f) => {
      const e = errorFor(f);
      if (e) found[f] = e;
    });
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) return;
    setSubmitting(true);
    try {
      await register({ name: values.name.trim(), email: values.email.trim(), password: values.password });
      navigate(next, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setErrors({ email: err.message });
      } else if (err instanceof ApiError && err.details) {
        setErrors({ name: err.details.name, email: err.details.email, password: err.details.password });
        setFormError(err.message);
      } else {
        setFormError(err instanceof Error ? err.message : 'Could not create the account.');
      }
      setSubmitting(false);
    }
  };

  const loginHref = next === '/workspace' ? '/login' : `/login?next=${encodeURIComponent(next)}`;
  return (
    <AuthLayout
      title="Create your account"
      lead="Run, measure and review your solutions, and keep the sessions you choose to save."
      footer={
        <>
          Already have an account? <Link to={loginHref}>Sign in</Link>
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
          label="Name"
          name="name"
          autoComplete="name"
          value={values.name}
          onChange={set('name')}
          onBlur={blur('name')}
          error={errors.name}
          disabled={submitting}
          required
          maxLength={80}
        />
        <TextField
          label="Email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          value={values.email}
          onChange={set('email')}
          onBlur={blur('email')}
          error={errors.email}
          disabled={submitting}
          required
          maxLength={254}
        />
        <PasswordField
          label="Password"
          name="password"
          autoComplete="new-password"
          value={values.password}
          onChange={set('password')}
          onBlur={blur('password')}
          error={errors.password}
          hint="At least 8 characters, with a letter and a number."
          disabled={submitting}
        />
        <PasswordField
          label="Confirm password"
          name="confirm"
          autoComplete="new-password"
          value={values.confirm}
          onChange={set('confirm')}
          onBlur={blur('confirm')}
          error={errors.confirm}
          disabled={submitting}
        />
        <button className="btn btn--primary auth__submit" type="submit" disabled={submitting}>
          {submitting ? 'Creating account…' : 'Create account'}
        </button>
      </form>
    </AuthLayout>
  );
}
