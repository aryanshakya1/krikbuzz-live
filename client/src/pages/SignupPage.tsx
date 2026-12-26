import { useState, type FormEvent } from 'react';
import { AlertCircle, UserPlus } from 'lucide-react';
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
    <div className="max-w-md mx-auto px-4 py-12">
      <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#F8FAFC] font-['Space_Grotesk']">
            Create fan account
          </h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Join Krikbuzz Live to follow every ball and future match predictions.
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
            <label htmlFor="signup-name" className="block text-sm font-medium text-[#94A3B8] mb-1.5">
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
              className="w-full rounded-lg border border-[#1F2937] bg-[#172033] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none focus:border-[#10B981]"
              placeholder="Aarav Sharma"
            />
          </div>

          <div>
            <label htmlFor="signup-email" className="block text-sm font-medium text-[#94A3B8] mb-1.5">
              Email
            </label>
            <input
              id="signup-email"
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
              htmlFor="signup-password"
              className="block text-sm font-medium text-[#94A3B8] mb-1.5"
            >
              Password (min 8 characters)
            </label>
            <input
              id="signup-password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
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
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            {isOffline
              ? 'Signup unavailable offline'
              : submitting
                ? 'Creating account...'
                : 'Create account'}
          </button>
        </form>

        <p className="text-xs text-[#94A3B8] text-center">
          Already have an account?{' '}
          <Link to="/login" className="text-[#10B981] hover:underline font-medium">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
