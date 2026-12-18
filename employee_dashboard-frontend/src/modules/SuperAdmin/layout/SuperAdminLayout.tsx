import { ReactNode, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Building2,
  CalendarCheck2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  UserCog,
  UsersRound,
  X,
} from 'lucide-react';
import CompanyLogo from '../../../components/common/CompanyLogo';
import { useAuth } from '../../../context/AuthContext';
import { clearDemoAdminSession } from '../../Authentication/services/auth.service';

interface SuperAdminLayoutProps {
  children: ReactNode;
}

const navItems = [
  { label: 'Overview Dashboard', icon: LayoutDashboard, path: '/super-admin' },
  { label: 'Branches & Timings', icon: Building2, path: '/super-admin/branches' },
  { label: 'Manage Admins', icon: UserCog, path: '/super-admin/admins' },
  { label: 'Employees & Transfers', icon: UsersRound, path: '/super-admin/employees' },
  { label: 'Attendance & Leaves', icon: CalendarCheck2, path: '/super-admin/attendance' },
  { label: 'Leave Management', icon: CalendarDays, path: '/super-admin/attendance/leaves', nested: true },
  { label: 'Live Audit Logs', icon: Activity, path: '/super-admin/audit-logs' },
  { label: 'Company Settings', icon: Settings, path: '/super-admin/settings' },
];

export function SuperAdminLayout({ children }: SuperAdminLayoutProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const formattedDate = new Intl.DateTimeFormat('en', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date());

  const handleLogout = async () => {
    await logout();
    await clearDemoAdminSession();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {mobileOpen && (
        <button
          aria-label="Close navigation menu"
          className="fixed inset-0 z-40 bg-slate-950/45 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileOpen(false)}
          type="button"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[17rem] flex-col border-r border-blue-950/20 bg-[#1E3A8A] text-white transition-all duration-300 lg:translate-x-0 ${
          collapsed ? 'lg:w-[5.5rem]' : 'lg:w-[17rem]'
        } ${mobileOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'}`}
      >
        <div
          className={`flex min-h-[76px] items-center justify-between gap-2 border-b border-white/10 px-3.5 py-3 ${
            collapsed ? 'lg:justify-center lg:px-2' : ''
          }`}
        >
          <div className={`flex min-w-0 flex-1 items-center ${collapsed ? 'lg:flex-none' : ''}`}>
            <div
              className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white shadow-sm transition-all duration-200 ${
                collapsed ? 'h-10 w-10 p-1.5' : 'h-[50px] w-full max-w-[195px] px-2.5 py-1.5'
              }`}
            >
              <CompanyLogo className="h-full w-full object-contain" />
            </div>
          </div>

          <button
            aria-label="Close navigation"
            className="ml-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/75 transition hover:bg-white/10 hover:text-white lg:hidden"
            onClick={() => setMobileOpen(false)}
            type="button"
          >
            <X className="h-5 w-5" />
          </button>

          <button
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/70 transition hover:bg-white/10 hover:text-white lg:flex ${
              collapsed ? 'lg:hidden' : ''
            }`}
            onClick={() => setCollapsed(true)}
            type="button"
          >
            <ChevronLeft className="h-[18px] w-[18px]" />
          </button>

          {collapsed && (
            <button
              aria-label="Expand sidebar"
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/70 transition hover:bg-white/10 hover:text-white lg:flex"
              onClick={() => setCollapsed(false)}
              type="button"
            >
              <ChevronRight className="h-[18px] w-[18px]" />
            </button>
          )}
        </div>

        <nav aria-label="Super Admin navigation" className="flex-1 space-y-1.5 overflow-y-auto px-3 py-6">
          <p
            className={`mb-3 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-blue-200/70 ${
              collapsed ? 'lg:hidden' : ''
            }`}
          >
            Enterprise Control
          </p>

          {navItems.map((item) => {
            const isActive =
              item.path === '/super-admin'
                ? location.pathname === '/super-admin'
                : location.pathname.startsWith(item.path);
            return (
              <button
                key={item.path}
                className={`group flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[13px] font-medium transition duration-150 ${
                  isActive
                    ? 'bg-white/15 text-white shadow-sm shadow-blue-950/20 ring-1 ring-inset ring-white/10'
                    : 'text-blue-100/80 hover:bg-white/10 hover:text-white'
                } ${item.nested && !collapsed ? 'ml-5 w-[calc(100%-1.25rem)] border-l border-white/20 rounded-l-none' : ''} ${collapsed ? 'lg:justify-center lg:px-0' : ''}`}
                onClick={() => {
                  navigate(item.path);
                  setMobileOpen(false);
                }}
                title={collapsed ? item.label : undefined}
                type="button"
              >
                <item.icon
                  aria-hidden="true"
                  className={`h-[18px] w-[18px] shrink-0 ${
                    isActive ? 'text-white' : 'text-blue-200 group-hover:text-white'
                  }`}
                  strokeWidth={1.9}
                />
                <span className={`truncate ${collapsed ? 'lg:hidden' : ''}`}>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-3">
          <button
            className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-blue-100/80 transition hover:bg-rose-500/20 hover:text-white ${
              collapsed ? 'lg:justify-center lg:px-0' : ''
            }`}
            onClick={handleLogout}
            type="button"
          >
            <LogOut className="h-[18px] w-[18px] shrink-0" />
            <span className={collapsed ? 'lg:hidden' : ''}>Sign Out</span>
          </button>
        </div>
      </aside>

      <div className={`min-h-screen transition-[padding] duration-300 ${collapsed ? 'lg:pl-[5.5rem]' : 'lg:pl-[17rem]'}`}>
        <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3">
              <button
                aria-label="Open menu"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 lg:hidden"
                onClick={() => setMobileOpen(true)}
                type="button"
              >
                <Menu className="h-5 w-5" />
              </button>
            </div>

            <div className="flex items-center gap-3">
              <span className="hidden items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 md:inline-flex">
                <CalendarDays className="h-3.5 w-3.5 text-blue-600" />
                {formattedDate}
              </span>
              <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#1E3A8A] text-xs font-bold text-white">
                  SA
                </div>
                <div className="hidden text-left sm:block">
                  <p className="text-xs font-semibold text-slate-900">Super Admin</p>
                  <p className="text-[11px] text-slate-500">{user?.email || 'superadmin@godavariwaves.com'}</p>
                </div>
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 sm:py-7 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}

export default SuperAdminLayout;
