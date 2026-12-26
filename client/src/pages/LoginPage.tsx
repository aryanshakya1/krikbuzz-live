import { useState, type FormEvent } from 'react';
import { AlertCircle, LogIn } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useIsOffline } from '../hooks/useIsOffline';

export function LoginPage() {
  const { login } = useAuth();
  const isOffline = useIsOffline();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login({ email, password });
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-md mx-auto px-4 py-12">
      <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#F8FAFC] font-['Space_Grotesk']">Sign in</h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Access your Krikbuzz Live fan or admin account.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-[#F43F5E]/30 bg-[#F43F5E]/10 p-3 flex items-start gap-2.5 text-sm text-[#F8FAFC]"
          >
            <AlertCircle className="h-4 w-4 text-[#F43F5E] shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-sm font-medium text-[#94A3B8] mb-1.5">
              Email
            </label>
            <input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-[#1F2937] bg-[#172033] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#10B981]"
              placeholder="fan@example.com"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-sm font-medium text-[#94A3B8] mb-1.5"
            >
              Password
            </label>
            <input
              id="login-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-[#1F2937] bg-[#172033] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#10B981]"
              placeholder="••••••••"
            />
          </div>

          <button
            type="submit"
            disabled={isOffline || submitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#090E17] font-semibold py-2.5 px-4 text-sm transition-colors disabled:opacity-60 cursor-pointer"
          >
            <LogIn className="h-4 w-4" aria-hidden="true" />
            {isOffline ? 'Sign in unavailable offline' : submitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <p className="text-xs text-[#94A3B8] text-center">
          New to Krikbuzz Live?{' '}
          <Link to="/signup" className="text-[#10B981] hover:underline font-medium">
            Create a fan account
          </Link>
        </p>
      </div>
    </div>
  );
}
