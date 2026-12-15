import { FormEvent, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Eye, EyeOff, LoaderCircle, LockKeyhole, Mail } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { extractApiError, SESSION_EXPIRED_NOTICE_KEY } from '../../../api/apiClient';

interface LoginFormErrors {
  email: string;
  password: string;
}

interface LoginFormProps {
  portal?: 'admin' | 'employee';
}

export const validateLoginEmail = (value: string): string => {
  if (!value || value.length === 0) {
    return 'Email is required.';
  }
  if (/\s/.test(value)) {
    return 'Email cannot contain spaces.';
  }
  if (!value.includes('@')) {
    return "Email must contain '@' and a valid domain.";
  }
  const parts = value.split('@');
  if (parts.length !== 2) {
    return 'Please enter a valid email address.';
  }
  const [local, domain] = parts;
  if (!local) {
    return 'Please enter a valid email address.';
  }
  if (
    !domain ||
    !/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(domain) ||
    domain.startsWith('.') ||
    domain.endsWith('.') ||
    domain.includes('..')
  ) {
    return "Email must contain '@' and a valid domain.";
  }
  if (
    !/^[a-zA-Z0-9._%+-]+$/.test(local) ||
    local.startsWith('.') ||
    local.endsWith('.') ||
    local.includes('..')
  ) {
    return 'Please enter a valid email address.';
  }
  return '';
};

export const validateLoginPassword = (value: string): string => {
  if (!value || value.length === 0) {
    return 'Password is required.';
  }
  if (/\s/.test(value)) {
    return 'Password cannot contain spaces.';
  }
  if (value.length < 6) {
    return 'Password must contain at least 6 characters.';
  }
  if (!/[A-Z]/.test(value)) {
    return 'Password must include at least one uppercase letter.';
  }
  if (!/[a-z]/.test(value)) {
    return 'Password must include at least one lowercase letter.';
  }
  if (!/[0-9]/.test(value)) {
    return 'Password must include at least one numeric digit.';
  }
  if (!/[^A-Za-z0-9\s]/.test(value)) {
    return 'Password must include at least one special character.';
  }
  return '';
};

function LoginForm({ portal }: LoginFormProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [touched, setTouched] = useState({ email: false, password: false });
  const [submitted, setSubmitted] = useState(false);
  const [authError, setAuthError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const navigate = useNavigate();
  const { login } = useAuth();

  useEffect(() => {
    try {
      const notice = sessionStorage.getItem(SESSION_EXPIRED_NOTICE_KEY);
      if (notice) {
        setAuthError(notice);
        sessionStorage.removeItem(SESSION_EXPIRED_NOTICE_KEY);
      }
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  const rawEmailError = validateLoginEmail(email);
  const rawPasswordError = validateLoginPassword(password);

  const showEmailState = touched.email || submitted;
  const showPasswordState = touched.password || submitted;

  const errors: LoginFormErrors = {
    email: showEmailState ? rawEmailError : '',
    password: showPasswordState ? rawPasswordError : '',
  };

  const isEmailValid = showEmailState && !rawEmailError && !authError;
  const isPasswordValid = showPasswordState && !rawPasswordError && !authError;
  const isFormValid = !rawEmailError && !rawPasswordError;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    setTouched({ email: true, password: true });
    setAuthError('');

    if (isLoading) return;
    if (!isFormValid) {
      event.currentTarget.querySelector<HTMLInputElement>(rawEmailError ? '#company-email' : '#password')?.focus();
      return;
    }

    setIsLoading(true);
    try {
      const user = await login(email, password, true, portal);
      if (user.mustChangePassword) {
        navigate('/change-password-required', { replace: true });
        return;
      }
      const isSuperAdminUser = user.role === 'Super Admin';
      const isAdminUser =
        (user.role === 'Admin' || user.role === 'HR') &&
        (user.dashboardAccess === 'admin' || user.dashboardAccess === 'both');

      if (portal === 'employee' && user.employee && !isSuperAdminUser) {
        navigate('/employee/dashboard', { replace: true });
      } else if (isSuperAdminUser) {
        navigate('/super-admin', { replace: true });
      } else if (isAdminUser) {
        navigate('/admin', { replace: true });
      } else {
        navigate('/employee/dashboard', { replace: true });
      }
    } catch (error) {
      setAuthError(extractApiError(error, 'Unable to sign in. Please try again.'));
    } finally {
      setIsLoading(false);
    }
  };

  const updateEmail = (value: string) => {
    setEmail(value);
    setTouched((previous) => (previous.email ? previous : { ...previous, email: true }));
    setAuthError('');
  };

  const updatePassword = (value: string) => {
    setPassword(value);
    setTouched((previous) => (previous.password ? previous : { ...previous, password: true }));
    setAuthError('');
  };

  return (
    <form className="space-y-4" noValidate autoComplete="off" onSubmit={handleSubmit}>
      <div>
        <label htmlFor="company-email" className="mb-1.5 block text-[13px] font-medium text-slate-700">
          Company Email <span className="text-rose-500">*</span>
        </label>
        <div className="relative">
          <Mail aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400" />
          <input
            autoComplete="off"
            className={`h-12 w-full rounded-xl border bg-white pl-11 pr-10 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:ring-4 sm:h-11 sm:text-[13px] ${
              errors.email
                ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-100'
                : isEmailValid
                  ? 'border-emerald-500 focus:border-emerald-500 focus:ring-emerald-100'
                  : 'border-slate-200 hover:border-slate-300 focus:border-blue-600 focus:ring-blue-600/10'
            }`}
            id="company-email"
            name="email"
            onBlur={() => setTouched((previous) => ({ ...previous, email: true }))}
            onChange={(event) => updateEmail(event.target.value)}
            placeholder={portal === 'employee' ? 'employee@gmail.com' : 'admin@gmail.com'}
            type="email"
            value={email}
            aria-describedby={errors.email ? 'company-email-error' : undefined}
            aria-invalid={Boolean(errors.email)}
          />
          {isEmailValid && (
            <CheckCircle2
              aria-hidden="true"
              className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-emerald-600"
            />
          )}
        </div>
        {errors.email && (
          <p className="login-error-enter mt-1.5 text-xs font-medium text-rose-600" id="company-email-error" role="alert">
            {errors.email}
          </p>
        )}
        {isEmailValid && (
          <p className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-emerald-600">
            <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" /> Valid email address
          </p>
        )}
      </div>

      <div>
        <label htmlFor="password" className="mb-1.5 block text-[13px] font-medium text-slate-700">
          Password <span className="text-rose-500">*</span>
        </label>
        <div className="relative">
          <LockKeyhole aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400" />
          <input
            autoComplete="current-password"
            className={`h-12 w-full rounded-xl border bg-white pl-11 pr-12 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:ring-4 sm:h-11 sm:text-[13px] ${
              errors.password
                ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-100'
                : isPasswordValid
                  ? 'border-emerald-500 focus:border-emerald-500 focus:ring-emerald-100'
                  : 'border-slate-200 hover:border-slate-300 focus:border-blue-600 focus:ring-blue-600/10'
            }`}
            id="password"
            name="password"
            onBlur={() => setTouched((previous) => ({ ...previous, password: true }))}
            onChange={(event) => updatePassword(event.target.value)}
            placeholder="Enter your password"
            type={showPassword ? 'text' : 'password'}
            value={password}
            aria-describedby={errors.password ? 'password-error' : undefined}
            aria-invalid={Boolean(errors.password)}
          />
          <button
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="absolute right-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            onClick={() => setShowPassword((visible) => !visible)}
            type="button"
          >
            {showPassword ? (
              <EyeOff aria-hidden="true" className="h-[18px] w-[18px]" />
            ) : (
              <Eye aria-hidden="true" className="h-[18px] w-[18px]" />
            )}
          </button>
        </div>
        {errors.password && (
          <p className="login-error-enter mt-1.5 text-xs font-medium text-rose-600" id="password-error" role="alert">
            {errors.password}
          </p>
        )}
        {isPasswordValid && (
          <p className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-emerald-600">
            <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" /> Password meets security requirements
          </p>
        )}
      </div>

      {authError && (
        <p className="login-error-enter rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs leading-5 text-rose-700" role="alert">
          {authError}
        </p>
      )}

      <button
        className="group flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:bg-blue-700 hover:shadow-md focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-600/30 active:translate-y-0 disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50 sm:h-11 sm:text-[13px]"
        disabled={isLoading}
        type="submit"
      >
        {isLoading ? (
          <>
            <LoaderCircle aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />
            Signing in...
          </>
        ) : (
          <>
            Sign in
            <ArrowRight aria-hidden="true" className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </>
        )}
      </button>
    </form>
  );
}

export default LoginForm;
