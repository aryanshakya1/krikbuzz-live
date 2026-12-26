import { useState, type FormEvent } from 'react';
import { AlertCircle, Eye, EyeOff, Radio, UserPlus } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useIsOffline } from '../hooks/useIsOffline';

export function SignupPage() {
  const { signup } = useAuth();
  const isOffline = useIsOffline();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await signup({ name, email, password });
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Signup failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-md mx-auto px-4 py-10 sm:py-14">
      <div className="kb-card rounded-2xl border border-kb-border bg-kb-surface p-6 sm:p-7 space-y-6">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-kb-primary-soft border border-kb-primary/35 flex items-center justify-center shrink-0">
            <Radio className="h-5 w-5 text-kb-primary" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-kb-text font-['Space_Grotesk']">
              Create fan account
            </h1>
            <p className="text-sm text-kb-muted mt-0.5">
              Join Krikbuzz Live for predictions, fan chat, Ask AI, and wicket alerts.
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-kb-danger/35 bg-kb-danger-soft p-3 flex items-start gap-2.5 text-sm text-kb-text"
          >
            <AlertCircle className="h-4 w-4 text-kb-danger shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label htmlFor="signup-name" className="block text-sm font-medium text-kb-muted mb-1.5">
              Name
            </label>
            <input
              id="signup-name"
              type="text"
              required
              minLength={2}
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-kb-border bg-kb-elevated px-3.5 py-2.5 text-sm text-kb-text placeholder:text-kb-subtle focus:outline-none focus:border-kb-primary"
              placeholder="Aarav Sharma"
            />
          </div>

          <div>
            <label
              htmlFor="signup-email"
              className="block text-sm font-medium text-kb-muted mb-1.5"
            >
              Email
            </label>
            <input
              id="signup-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-kb-border bg-kb-elevated px-3.5 py-2.5 text-sm text-kb-text placeholder:text-kb-subtle focus:outline-none focus:border-kb-primary"
              placeholder="fan@example.com"
            />
          </div>

          <div>
            <label
              htmlFor="signup-password"
              className="block text-sm font-medium text-kb-muted mb-1.5"
            >
              Password (min 8 characters)
            </label>
            <div className="relative">
              <input
                id="signup-password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-kb-border bg-kb-elevated pl-3.5 pr-11 py-2.5 text-sm text-kb-text placeholder:text-kb-subtle focus:outline-none focus:border-kb-primary"
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-kb-muted hover:text-kb-text cursor-pointer focus-visible:outline-2 focus-visible:outline-kb-primary rounded"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isOffline || submitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-kb-primary hover:bg-kb-primary-hover text-kb-on-primary font-semibold py-2.5 px-4 text-sm transition-colors disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-kb-primary"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            {isOffline
              ? 'Signup unavailable offline'
              : submitting
                ? 'Creating account...'
                : 'Create account'}
          </button>
        </form>

        <p className="text-xs text-kb-muted text-center">
          Already have an account?{' '}
          <Link to="/login" className="text-kb-primary hover:underline font-medium">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
