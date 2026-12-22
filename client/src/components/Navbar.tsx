import { Activity, LogIn, LogOut, Radio, Shield, UserPlus } from 'lucide-react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function Navbar() {
  const { user, logout } = useAuth();

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
      isActive
        ? 'bg-[#172033] text-[#F8FAFC] border border-[#1F2937]'
        : 'text-[#94A3B8] hover:text-[#F8FAFC]'
    }`;

  return (
    <header className="border-b border-[#1F2937] bg-[#111827]/95 backdrop-blur-sm sticky top-0 z-20">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between gap-3">
        <Link to="/" className="flex items-center gap-2.5 min-w-0">
          <div className="h-9 w-9 rounded-lg bg-[#10B981]/15 border border-[#10B981]/30 flex items-center justify-center shrink-0">
            <Radio className="h-5 w-5 text-[#10B981]" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <span className="block text-base sm:text-lg font-bold tracking-tight text-[#F8FAFC] truncate font-['Space_Grotesk']">
              Krikbuzz Live
            </span>
            <span className="hidden sm:block text-xs text-[#94A3B8] truncate">
              Every ball. Every moment. Beyond the score.
            </span>
          </div>
        </Link>

        <nav aria-label="Primary navigation" className="flex items-center gap-1.5 flex-wrap">
          <NavLink to="/" className={navLinkClass} end>
            Match Centre
          </NavLink>
          <NavLink to="/system-status" className={navLinkClass}>
            <span className="inline-flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              Status
            </span>
          </NavLink>
          {user?.role === 'admin' && (
            <NavLink to="/admin" className={navLinkClass}>
              <span className="inline-flex items-center gap-1.5 text-[#10B981]">
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                Admin
              </span>
            </NavLink>
          )}
        </nav>

        <div className="flex items-center gap-2">
          {user ? (
            <>
              <span className="hidden sm:inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-[#172033] border border-[#1F2937] text-xs text-[#F8FAFC]">
                <span className="font-medium truncate max-w-32">{user.name}</span>
                <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-[#10B981]/15 text-[#10B981] font-semibold">
                  {user.role}
                </span>
              </span>
              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#172033] hover:bg-[#1F2937] text-[#F8FAFC] border border-[#1F2937] transition-colors cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Logout
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#172033] hover:bg-[#1F2937] text-[#F8FAFC] border border-[#1F2937] transition-colors"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                Login
              </Link>
              <Link
                to="/signup"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#10B981] hover:bg-[#059669] text-[#090E17] font-semibold transition-colors"
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Signup
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
