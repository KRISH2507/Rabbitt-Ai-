import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Boxes,
  FileSpreadsheet,
  Sparkles,
  Bot,
  LogOut,
  Shield,
} from 'lucide-react';
import { apiFetch, getStoredToken, setStoredToken } from './api';
import { User } from './types';
import { LoginView } from './components/LoginView';
import { OverviewPage } from './pages/OverviewPage';
import { InventoryPage } from './pages/InventoryPage';
import { ExcelPage } from './pages/ExcelPage';
import { PromptStudioPage } from './pages/PromptStudioPage';
import { AgentMcpPage } from './pages/AgentMcpPage';

type TabId = 'overview' | 'inventory' | 'excel' | 'prompts' | 'agents';

export const App: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeTab, setActiveTab] = useState<TabId>('overview');

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setCheckingAuth(false);
      return;
    }
    apiFetch<{ user: User }>('/api/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => setStoredToken(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-sm text-slate-400">
        Verifying AdminOS session...
      </div>
    );
  }

  if (!user) {
    return <LoginView onLogin={setUser} />;
  }

  const navItems: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'inventory', label: 'Inventory & Sales', icon: Boxes },
    { id: 'excel', label: 'Excel I/O', icon: FileSpreadsheet },
    { id: 'prompts', label: 'Prompt Studio', icon: Sparkles },
    { id: 'agents', label: 'Agents & MCP', icon: Bot },
  ];

  function handleLogout() {
    setStoredToken(null);
    setUser(null);
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="w-full md:w-64 bg-slate-900 border-b md:border-b-0 md:border-r border-slate-800 flex flex-col justify-between shrink-0">
        <div>
          <div className="p-5 border-b border-slate-800">
            <div className="text-lg font-bold tracking-tight text-white">
              Blackberrys <span className="text-indigo-400">AdminOS</span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Internal D2C Inventory Control Plane
            </div>
          </div>

          <nav className="p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-white truncate">
              <Shield className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span className="truncate">{user.name}</span>
            </div>
            <div className="text-[11px] text-slate-400 truncate mt-0.5">{user.email}</div>
            <span className="inline-block mt-2 text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
              {user.role}
            </span>
          </div>

          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-5 md:p-8 overflow-y-auto">
        <div className="max-w-7xl mx-auto">
          {activeTab === 'overview' && <OverviewPage />}
          {activeTab === 'inventory' && <InventoryPage user={user} />}
          {activeTab === 'excel' && <ExcelPage user={user} />}
          {activeTab === 'prompts' && (
            <PromptStudioPage user={user} onNavigateExcel={() => setActiveTab('excel')} />
          )}
          {activeTab === 'agents' && <AgentMcpPage user={user} />}
        </div>
      </main>
    </div>
  );
};

export default App;
