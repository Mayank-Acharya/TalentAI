import React, { useState, useEffect, Suspense, lazy } from 'react';
import Landing from './pages/Landing';
import Login from './pages/Login';
import Sidebar from './components/Sidebar';
import { I18nProvider, useI18n } from './i18n/I18nContext';
import { Crown, Lock, ArrowRight, LogOut, Clock, GraduationCap, Building2, Award, Flame, Swords, Calendar } from 'lucide-react';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Interviews = lazy(() => import('./pages/Interviews'));
const QuestionBank = lazy(() => import('./pages/QuestionBank'));
const Candidates = lazy(() => import('./pages/Candidates'));
const ResumeParser = lazy(() => import('./pages/ResumeParser'));
const Billing = lazy(() => import('./pages/Billing'));
const Settings = lazy(() => import('./pages/Settings'));
const Session = lazy(() => import('./pages/Session'));
const Arena = lazy(() => import('./pages/Arena'));
const SolvedTracker = lazy(() => import('./pages/SolvedTracker'));
const AdminPanel = lazy(() => import('./pages/AdminPanel'));
const NoraCopilotWidget = lazy(() => import('./components/NoraCopilotWidget'));

function PageLoader() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '80px 24px', width: '100%' }}>
      <div style={{ width: 28, height: 28, border: '3px solid var(--border)', borderTopColor: 'var(--brand)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
    </div>
  );
}

function AppInner() {
  const { isTranslatingUI, langConfig } = useI18n();
  // Navigation states
  const [page, setPage] = useState<'landing' | 'login' | 'dashboard' | 'session'>('landing');
  const [sessionToken, setSessionToken] = useState('');

  // Auth states
  const [token, setToken] = useState(localStorage.getItem('token') || '');
  const [user, setUser] = useState<any>(null);
  const [company, setCompany] = useState<any>(null);

  // Active sidebar tab
  const [activeTab, setActiveTab] = useState('dashboard');

  // Single Unified Dynamic Student Points & Tier
  const [studentPoints, setStudentPoints] = useState<number>(0);
  const [studentTier, setStudentTier] = useState<string>('BRONZE');

  // Trial tick state (for countdown updates every 30 seconds)
  const [, setTick] = useState(0);
  const [serverPaid, setServerPaid] = useState<boolean | null>(null);

  // ── Dark / Light mode ─────────────────────────────
  const [isDark, setIsDark] = useState(() => {
    const stored = localStorage.getItem('theme');
    if (stored) return stored === 'dark';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.remove('light');
    } else {
      document.documentElement.classList.add('light');
    }
    localStorage.setItem('theme', isDark ? 'dark' : 'light');
  }, [isDark]);

  // Load Auth data on mount
  useEffect(() => {
    const storedUser = localStorage.getItem('user');
    const storedCompany = localStorage.getItem('company');
    let parsedUser: any = null;
    if (storedUser) {
      parsedUser = JSON.parse(storedUser);
      setUser(parsedUser);
    }
    if (storedCompany) setCompany(JSON.parse(storedCompany));

    const isFounder = parsedUser?.role === 'SUPER_ADMIN' || parsedUser?.email?.toLowerCase() === 'mayankacharya0701@gmail.com';
    const path = window.location.pathname;
    const params = new URLSearchParams(window.location.search);
    const reqTab = params.get('tab');
    if (path.startsWith('/session/')) {
      const tok = path.split('/')[2];
      if (tok) { setSessionToken(tok); setPage('session'); }
    } else if (token) {
      setPage('dashboard');
      if (isFounder) {
        setActiveTab(reqTab === 'settings' ? 'settings' : 'admin-approvals');
      } else if (reqTab) {
        setActiveTab(reqTab);
      } else if (parsedUser?.role === 'STUDENT') {
        setActiveTab('questions');
      }
    }
  }, [token]);

  // Verify real subscription state from backend (prevents client-side localStorage bypass)
  useEffect(() => {
    if (!token) {
      setServerPaid(null);
      return;
    }
    const checkSubscription = () => {
      fetch('/api/billing/subscription', {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((r) => {
          if (r.status === 401 || r.status === 403) {
            handleLogout();
            return null;
          }
          return r.ok ? r.json() : null;
        })
        .then((d) => {
          if (d && typeof d.isPaid === 'boolean') {
            setServerPaid(d.isPaid);
            if (d.activePlan) {
              setCompany((prev: any) => (prev ? { ...prev, plan: d.activePlan } : prev));
            }
          }
        })
        .catch(() => {});
    };
    checkSubscription();
    window.addEventListener('focus', checkSubscription);
    return () => window.removeEventListener('focus', checkSubscription);
  }, [token]);

  // Periodic trial tick
  useEffect(() => {
    const interval = setInterval(() => setTick(t => t + 1), 30000);
    return () => clearInterval(interval);
  }, []);

  const isMasterOwner = user?.isMaster === true || 
    user?.role === 'SUPER_ADMIN' || 
    user?.email?.toLowerCase() === 'mayankacharya0701@gmail.com';

  const isStudent = user?.role === 'STUDENT';

  // ── Unified Dynamic Points Synchronization ──
  useEffect(() => {
    if (!token || !isStudent) return;
    const fetchPoints = async () => {
      try {
        const res = await fetch('/api/student/points-summary', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          setStudentPoints(data.points ?? 0);
          setStudentTier(data.tier ?? 'BRONZE');
        }
      } catch (e) {
        // silently fallback
      }
    };
    fetchPoints();

    const handleUpdate = (e: any) => {
      if (e.detail?.points !== undefined) {
        setStudentPoints(e.detail.points);
        if (e.detail?.tier) setStudentTier(e.detail.tier);
      } else {
        fetchPoints();
      }
    };

    window.addEventListener('talentai_points_updated', handleUpdate);
    return () => window.removeEventListener('talentai_points_updated', handleUpdate);
  }, [token, isStudent]);

  // ── Free Trial Logic: 7 Days for Students, 2 Hours for Organizations ──
  const trialDurationMs = isStudent 
    ? 7 * 24 * 60 * 60 * 1000   // 7 days
    : 2 * 60 * 60 * 1000;        // 2 hours

  const getTrialStartTime = (): number => {
    if (user?.createdAt) {
      const parsed = new Date(user.createdAt).getTime();
      if (!isNaN(parsed) && parsed > 0) return parsed;
    }
    const key = `talentai_trial_start_${user?.id || user?.email || 'default'}`;
    const stored = localStorage.getItem(key);
    if (stored) {
      const val = parseInt(stored, 10);
      if (!isNaN(val) && val > 0) return val;
    }
    const now = Date.now();
    localStorage.setItem(key, String(now));
    return now;
  };

  const PAID_PLAN_KEYS = ['STUDENT', 'STUDENT_PRO', 'ORGANISATION', 'GLOBAL_GROWTH', 'GROWTH', 'ENTERPRISE', 'PRO'];
  const isPaid =
    serverPaid === true ||
    (serverPaid === null && (user?.isPaid === true || PAID_PLAN_KEYS.includes(company?.plan)));

  const trialStartTime = user ? getTrialStartTime() : Date.now();
  const timeElapsed = Date.now() - trialStartTime;
  const timeRemaining = Math.max(0, trialDurationMs - timeElapsed);
  const isTrialExpired = !isMasterOwner && !isPaid && (timeElapsed >= trialDurationMs);

  const formatRemaining = () => {
    if (isStudent) {
      const days = Math.floor(timeRemaining / (24 * 60 * 60 * 1000));
      const hours = Math.floor((timeRemaining % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
      if (days > 0) return `${days}d ${hours}h remaining`;
      const mins = Math.floor((timeRemaining % (60 * 60 * 1000)) / (60 * 1000));
      return `${hours}h ${mins}m remaining`;
    } else {
      const hours = Math.floor(timeRemaining / (60 * 60 * 1000));
      const mins = Math.floor((timeRemaining % (60 * 60 * 1000)) / (60 * 1000));
      return `${hours}h ${mins}m remaining`;
    }
  };

  const handleTabChange = (newTab: string) => {
    setActiveTab(newTab);
  };

  const handleAuthSuccess = (newToken: string, newUser: any, newCompany: any) => {
    setToken(newToken);
    setUser(newUser);
    setCompany(newCompany);
    setPage('dashboard');
    const isFounder = newUser?.role === 'SUPER_ADMIN' || newUser?.email?.toLowerCase() === 'mayankacharya0701@gmail.com';
    const initialTab = isFounder ? 'admin-approvals' : newUser?.role === 'STUDENT' ? 'questions' : 'dashboard';
    setActiveTab(initialTab);
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('company');
    setToken('');
    setUser(null);
    setCompany(null);
    setPage('landing');
  };

  const handleCompanyUpdate = (updatedCompany: any) => {
    setCompany(updatedCompany);
    if (updatedCompany) {
      localStorage.setItem('company', JSON.stringify(updatedCompany));
    }
    if (PAID_PLAN_KEYS.includes(updatedCompany?.plan)) {
      setServerPaid(true);
    }
  };

  // ── Page router ────────────────────────────────────
  if (page === 'session') {
    return (
      <Suspense fallback={<PageLoader />}>
        <Session token={sessionToken} />
      </Suspense>
    );
  }

  // Unauthenticated users
  if (!token) {
    if (page === 'landing') return <Landing onNavigate={(p) => setPage(p as any)} />;
    return (
      <Login
        onAuthSuccess={handleAuthSuccess}
        onNavigate={(p) => setPage(p as any)}
      />
    );
  }

  if (page === 'landing') return <Landing onNavigate={(p) => setPage(p as any)} />;
  if (page === 'login') {
    return (
      <Login
        onAuthSuccess={handleAuthSuccess}
        onNavigate={(p) => setPage(p as any)}
      />
    );
  }

  return (
    <div
      id="app-i18n-root"
      className="flex flex-col h-screen w-screen overflow-hidden"
      style={{
        background: 'var(--bg-primary)',
        color: 'var(--text-primary)',
        fontFamily: "'Inter', sans-serif",
      }}
    >
      {/* ── Main App Layout ── */}
      <div className="flex flex-1 min-h-0 w-screen overflow-hidden">
        {/* Sidebar */}
        <Sidebar
          activeTab={activeTab}
          onTabChange={handleTabChange}
          user={user}
          company={company}
          onLogout={handleLogout}
          isDark={isDark}
          onToggleDark={() => setIsDark(d => !d)}
          isPaid={isPaid}
          isMasterOwner={isMasterOwner}
          trialRemainingText={formatRemaining()}
          onUpgradeClick={() => setActiveTab('billing')}
        />

        {/* Main Content Area */}
        <main className="flex-1 flex flex-col min-w-0 h-full overflow-y-auto relative">
          {/* Centered Top Progress & Points Bar for Students */}
          {isStudent && (
            <div
              className="w-full flex items-center justify-center px-4 py-2 sticky top-0 z-30 shrink-0 backdrop-blur-md"
              style={{
                borderBottom: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : '#e2e8f0'}`,
                background: isDark ? 'rgba(10, 15, 30, 0.92)' : 'rgba(255, 255, 255, 0.95)',
              }}
            >
              <div
                className="flex items-center gap-3 px-4 py-1.5 rounded-full"
                style={{
                  background: isDark
                    ? 'linear-gradient(90deg, rgba(245,158,11,0.14), rgba(99,102,241,0.14), rgba(16,185,129,0.12))'
                    : '#f8fafc',
                  border: `1px solid ${isDark ? 'rgba(251, 191, 36, 0.35)' : '#cbd5e1'}`,
                  boxShadow: isDark
                    ? '0 4px 18px -4px rgba(0,0,0,0.45)'
                    : '0 4px 14px -4px rgba(15,23,42,0.10)',
                }}
              >
                <div
                  onClick={() => setActiveTab('arena')}
                  className="flex items-center gap-2 cursor-pointer group"
                  title="Open 1v1 Arena & Leaderboard"
                >
                  <div
                    className="w-6 h-6 rounded-full flex items-center justify-center text-white shadow-sm group-hover:scale-105 transition-transform"
                    style={{ background: 'linear-gradient(135deg, #f59e0b, #ea580c)' }}
                  >
                    <Award className="w-3.5 h-3.5" />
                  </div>
                  <span
                    className="font-mono text-sm font-black tracking-tight"
                    style={{ color: isDark ? '#f8fafc' : '#0f172a' }}
                  >
                    {studentPoints}{' '}
                    <span
                      className="text-xs font-extrabold"
                      style={{ color: isDark ? '#fbbf24' : '#b45309' }}
                    >
                      pts
                    </span>
                  </span>
                </div>

                <span
                  className="h-4 w-px"
                  style={{ background: isDark ? 'rgba(255,255,255,0.15)' : '#cbd5e1' }}
                />

                <span
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider"
                  style={{
                    background: isDark ? 'rgba(245,158,11,0.18)' : '#fef3c7',
                    color: isDark ? '#fcd34d' : '#92400e',
                    border: `1px solid ${isDark ? 'rgba(251,191,36,0.35)' : '#f59e0b'}`,
                  }}
                >
                  <Flame className="w-3 h-3" style={{ color: isDark ? '#fb923c' : '#ea580c' }} />
                  {studentTier}
                </span>

                <span
                  className="hidden sm:inline-block h-4 w-px"
                  style={{ background: isDark ? 'rgba(255,255,255,0.15)' : '#cbd5e1' }}
                />

                <div className="hidden sm:flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('arena')}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold transition-all cursor-pointer shadow-sm hover:opacity-90"
                    style={{
                      background: isDark ? 'rgba(99,102,241,0.24)' : '#4f46e5',
                      color: isDark ? '#c7d2fe' : '#ffffff',
                      border: `1px solid ${isDark ? 'rgba(129,140,248,0.45)' : '#4338ca'}`,
                    }}
                  >
                    <Swords className="w-3 h-3" /> 1v1 Arena
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('tracker')}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold transition-all cursor-pointer shadow-sm hover:opacity-90"
                    style={{
                      background: isDark ? 'rgba(16,185,129,0.22)' : '#059669',
                      color: isDark ? '#a7f3d0' : '#ffffff',
                      border: `1px solid ${isDark ? 'rgba(52,211,153,0.4)' : '#047857'}`,
                    }}
                  >
                    <Calendar className="w-3 h-3" /> Streak
                  </button>
                </div>
                {isTranslatingUI && (
                  <span
                    data-no-translate="true"
                    className="text-[10px] font-bold px-2 py-0.5 rounded-full animate-pulse"
                    style={{
                      background: isDark ? 'rgba(59,130,246,0.2)' : '#dbeafe',
                      color: isDark ? '#93c5fd' : '#1d4ed8',
                    }}
                  >
                    {langConfig.flag} Translating...
                  </span>
                )}
              </div>
            </div>
          )}

          <Suspense fallback={<PageLoader />}>
            {activeTab === 'admin-approvals' && isMasterOwner && <AdminPanel token={token} user={user} />}
            {activeTab === 'dashboard'     && (isMasterOwner ? <AdminPanel token={token} user={user} /> : <Dashboard token={token} onTabChange={handleTabChange} />)}
            {activeTab === 'interviews'    && (!isStudent ? <Interviews token={token} /> : <QuestionBank token={token} />)}
            {activeTab === 'questions'     && <QuestionBank token={token} />}
            {activeTab === 'tracker'       && <SolvedTracker token={token} />}
            {activeTab === 'arena'         && <Arena token={token} />}
            {activeTab === 'candidates'    && <Candidates token={token} user={user} />}
            {activeTab === 'resume-parser' && <ResumeParser token={token} />}
            {activeTab === 'billing'       && (
              <Billing 
                token={token} 
                company={company} 
                onCompanyUpdate={handleCompanyUpdate} 
                user={user} 
              />
            )}
            {activeTab === 'settings'      && (
              <Settings 
                token={token} 
                company={company} 
                onCompanyUpdate={handleCompanyUpdate} 
                user={user} 
                onUserUpdate={(updatedUser) => {
                  setUser(updatedUser);
                  localStorage.setItem('user', JSON.stringify(updatedUser));
                }}
              />
            )}
          </Suspense>
        </main>
      </div>

      {/* ── Nora AI Recruiter Copilot / Student Mock Coach Floating Widget ── */}
      {token && user && !isMasterOwner && !isTrialExpired && !(isStudent && activeTab === 'questions') && (
        <Suspense fallback={null}>
          <NoraCopilotWidget token={token} user={user} />
        </Suspense>
      )}

      {/* ── Trial Expired Redirect Overlay (Locks app & redirects to billing) ── */}
      {isTrialExpired && activeTab !== 'billing' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-fade-in-up">
          <div className="w-full max-w-md rounded-3xl p-8 bg-[var(--bg-card)] border border-red-500/40 shadow-2xl text-center space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-red-500/20 border border-red-500/30 flex items-center justify-center mx-auto text-red-500">
              <Lock className="w-8 h-8" />
            </div>

            <div>
              <span className="text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full bg-red-500/20 text-red-400 border border-red-500/30 inline-block mb-2">
                {isStudent ? '7-Day Free Trial Expired' : '2-Hour Free Trial Expired'}
              </span>
              <h2 className="text-2xl font-black text-[var(--text-primary)]">
                Upgrade to Keep Access
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-2 leading-relaxed">
                {isStudent
                  ? 'Your 7-day student trial has concluded. Activate your Student Pass for ₹199/month to continue unlimited practice, arena duels, and ATS resume scans.'
                  : 'Your 2-hour organization trial has concluded. Upgrade to the Recruiter Suite for ₹1,999/month for full candidate pipeline & AI proctoring.'}
              </p>
            </div>

            <button
              onClick={() => setActiveTab('billing')}
              className="w-full py-3.5 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 text-white font-black text-xs shadow-lg shadow-indigo-600/30 hover:brightness-110 transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Unlock Access via Instant UPI Scanner (₹{isStudent ? 199 : 1999})</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <p className="text-[11px] font-bold text-[var(--text-secondary)]">
              Need payment or approval support? Call / WhatsApp:{' '}
              <a href="tel:+917008185976" className="text-emerald-500 font-mono underline">+91 7008185976</a>
            </p>

            <button
              onClick={handleLogout}
              className="text-xs text-[var(--text-muted)] hover:text-red-500 transition-colors cursor-pointer"
            >
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean; errorMsg: string }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }
  static getDerivedStateFromError(error: any) {
    return { hasError: true, errorMsg: error?.message || 'Unexpected rendering error' };
  }
  componentDidCatch(error: any) {
    console.error('TalentAI UI Error:', error);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-screen flex items-center justify-center p-6" style={{ background: 'var(--bg-primary)', color: 'var(--text-primary)' }}>
          <div style={{ maxWidth: 460, width: '100%', background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 18, padding: 28, textAlign: 'center', boxShadow: '0 20px 50px rgba(0,0,0,0.25)' }}>
            <h2 style={{ margin: '0 0 8px', fontSize: '1.15rem', fontWeight: 900 }}>Something went wrong rendering this view</h2>
            <p style={{ margin: '0 0 18px', fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>{this.state.errorMsg}</p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, errorMsg: '' })}
                style={{ padding: '9px 16px', borderRadius: 10, border: 'none', background: '#2563eb', color: '#fff', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}
              >
                Recover View
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                style={{ padding: '9px 16px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--bg-secondary)', color: 'var(--text-primary)', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' }}
              >
                Reload Page
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <I18nProvider>
        <AppInner />
      </I18nProvider>
    </AppErrorBoundary>
  );
}
