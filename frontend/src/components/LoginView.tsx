import React, { useState } from 'react';
import { ShieldCheck, Lock, Mail, Sparkles, Bot, ArrowRight } from 'lucide-react';
import { apiFetch, setStoredToken } from '../api';
import { User } from '../types';

interface Props {
  onLogin: (user: User) => void;
}

const DEMO_ACCOUNTS = [
  {
    label: 'Admin (Full Access)',
    email: 'admin@blackberrys.local',
    password: 'Admin@123',
    badge: 'admin',
    desc: 'Full CRUD, Excel Import/Export, Prompt CRUD, Agent Management, Delete',
  },
  {
    label: 'Inventory Manager',
    email: 'manager@blackberrys.local',
    password: 'Manager@123',
    badge: 'inventory_manager',
    desc: 'Catalog/Stock CRUD, Excel Import/Export, Prompt Updates (No Delete / Agent Mgmt)',
  },
  {
    label: 'Merch Analyst (Read + BI)',
    email: 'analyst@blackberrys.local',
    password: 'Analyst@123',
    badge: 'analyst',
    desc: 'Read Catalog/Sales, Excel Export, Prompt Dashboards (Writes Blocked 403)',
  },
];

export const LoginView: React.FC<Props> = ({ onLogin }) => {
  const [email, setEmail] = useState('admin@blackberrys.local');
  const [password, setPassword] = useState('Admin@123');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submitLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ access_token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setStoredToken(res.access_token);
      onLogin(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6">
      <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch">
        {/* Left: Brand & System Architecture Summary */}
        <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/60 border border-slate-800 rounded-2xl p-8 flex flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-xs font-medium mb-6">
              <Lock className="w-3.5 h-3.5" />
              Internal Admin-Only Control Plane (No Public Storefront)
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-white">
              Blackberrys <span className="text-indigo-400">AdminOS</span>
            </h1>
            <p className="text-slate-400 mt-3 text-sm leading-relaxed">
              D2C Menswear Inventory Management System powered by real Blackberrys catalog data,
              Excel bulk workflows, Prompt-Ready CRUD & Dashboards, Agentic JSON Serving, and an
              authenticated MCP Server.
            </p>

            <div className="mt-8 space-y-3">
              <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                <Sparkles className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-medium text-slate-100">Prompt-Ready CRUD & BI</div>
                  <div className="text-xs text-slate-400">
                    Manage SKUs, trigger Excel exports, and generate live Recharts dashboards via text prompts.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                <Bot className="w-5 h-5 text-indigo-400 shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-medium text-slate-100">Agentic JSON & MCP Server</div>
                  <div className="text-xs text-slate-400">
                    Dedicated <code className="text-indigo-300">/agent/v1/*</code> endpoints and MCP tools protected by scoped Agent JWT RBAC.
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-800/80 text-xs text-slate-500 flex items-center justify-between">
            <span>Seeded Brand: Blackberrys Menswear</span>
            <span>Agent Manifest: /agent/v1/manifest</span>
          </div>
        </div>

        {/* Right: Login Form + One-Click Demo RBAC Roles */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-white font-semibold text-lg mb-1">
              <ShieldCheck className="w-5 h-5 text-indigo-400" />
              Admin Sign In
            </div>
            <p className="text-xs text-slate-400 mb-6">
              Sign in with your RBAC credentials or click a demo role below to test permissions.
            </p>

            <form onSubmit={submitLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-3 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500"
                    placeholder="admin@blackberrys.local"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-3 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500"
                    placeholder="••••••••"
                  />
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white font-medium py-2.5 rounded-lg text-sm transition flex items-center justify-center gap-2 cursor-pointer"
              >
                {loading ? 'Authenticating...' : 'Sign In to AdminOS'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>

          <div className="mt-6 pt-5 border-t border-slate-800">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
              Quick-Fill Evaluator RBAC Credentials
            </div>
            <div className="space-y-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword(acc.password);
                  }}
                  className={`w-full text-left p-2.5 rounded-lg border transition cursor-pointer ${
                    email === acc.email
                      ? 'bg-indigo-500/10 border-indigo-500/50'
                      : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-200">{acc.label}</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-indigo-300">
                      {acc.badge}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{acc.desc}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
