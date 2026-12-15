import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Send,
  Download,
  Bookmark,
  ShieldAlert,
  CheckCircle2,
  Upload,
  LayoutDashboard,
} from 'lucide-react';
import { apiFetch, downloadWithAuth } from '../api';
import { DashboardSpec, PromptResponse, User } from '../types';
import { DashboardRenderer } from '../components/DashboardRenderer';

interface Props {
  user: User;
  onNavigateExcel: () => void;
}

const EXAMPLE_PROMPTS = [
  {
    label: 'Dashboard: Revenue & Low Stock',
    prompt: 'Build a dashboard showing revenue by category, channel split, and low stock alerts',
  },
  {
    label: 'Dashboard: Warehouse & Top SKUs',
    prompt: 'Visualize warehouse stock valuation, sales trend, and top selling SKUs',
  },
  {
    label: 'Read: Low Stock Formal Shirts',
    prompt: 'Show all low stock Formal Shirts in inventory',
  },
  {
    label: 'Create: New Blazer SKU',
    prompt: 'Add product "Blackberrys Cashmere Navy Blazer" in Blazers SKU BB-CASH-777 price 12999 stock 35 in Gurugram-HQ',
  },
  {
    label: 'Update: Adjust Stock',
    prompt: 'Increase stock for SKU 8909520551264 by 20',
  },
  {
    label: 'Export: Low Stock Excel',
    prompt: 'Export low stock inventory report as xlsx',
  },
  {
    label: 'Upload: Trigger Bulk Excel',
    prompt: 'Upload inventory Excel sheet',
  },
  {
    label: 'Delete (Admin Only)',
    prompt: 'Delete SKU BB-CASH-777',
  },
];

interface SavedDashboard {
  id: number;
  title: string;
  prompt: string;
  spec: DashboardSpec;
  created_by: string;
  created_at: string;
}

export const PromptStudioPage: React.FC<Props> = ({ user, onNavigateExcel }) => {
  const [prompt, setPrompt] = useState('');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<PromptResponse | null>(null);
  const [error, setError] = useState('');
  const [savedDashboards, setSavedDashboards] = useState<SavedDashboard[]>([]);
  const [saveNotice, setSaveNotice] = useState('');

  async function loadSaved() {
    try {
      const res = await apiFetch<{ dashboards: SavedDashboard[] }>('/api/prompts/dashboards');
      setSavedDashboards(res.dashboards);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadSaved();
  }, []);

  async function runPrompt(promptText: string) {
    if (!promptText.trim()) return;
    setPrompt(promptText);
    setRunning(true);
    setError('');
    setSaveNotice('');
    try {
      const res = await apiFetch<PromptResponse>('/api/prompts/execute', {
        method: 'POST',
        body: JSON.stringify({ prompt: promptText }),
      });
      setResult(res);
    } catch (err) {
      const e = err as Error & { payload?: PromptResponse };
      if (e.payload && e.payload.allowed === false) {
        setResult(e.payload);
      } else {
        setError(e.message);
      }
    } finally {
      setRunning(false);
    }
  }

  async function handleSaveDashboard() {
    if (!result?.dashboard) return;
    try {
      await apiFetch('/api/prompts/dashboards', {
        method: 'POST',
        body: JSON.stringify({
          title: result.dashboard.title,
          prompt,
          spec: result.dashboard,
        }),
      });
      setSaveNotice('Dashboard pinned to Saved Dashboards.');
      loadSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save dashboard');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-indigo-400" />
          Prompt Studio — CRUD, Exports & On-Demand Dashboards
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Type natural language prompts to query/mutate inventory, trigger Excel workflows, or generate live dashboards. Strict RBAC applies to your role (<span className="font-mono text-indigo-300">{user.role}</span>).
        </p>
      </div>

      {/* Prompt Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runPrompt(prompt);
        }}
        className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3"
      >
        <div className="flex gap-2">
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder='Try: "Build a dashboard showing revenue by category and low stock alerts" or "Increase stock for SKU 8909520551264 by 20"'
            className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            disabled={running}
            className="px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            {running ? 'Running...' : 'Execute'}
          </button>
        </div>

        {/* Example Chips */}
        <div className="flex flex-wrap gap-2">
          {EXAMPLE_PROMPTS.map((ex) => (
            <button
              key={ex.label}
              type="button"
              onClick={() => runPrompt(ex.prompt)}
              className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[11px] text-slate-300 transition cursor-pointer"
            >
              {ex.label}
            </button>
          ))}
        </div>
      </form>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
          {error}
        </div>
      )}

      {/* Prompt Result */}
      {result && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
            <div className="flex items-center gap-2.5">
              {result.allowed ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
              ) : (
                <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" />
              )}
              <div>
                <div className={`text-sm font-medium ${result.allowed ? 'text-white' : 'text-rose-300'}`}>
                  {result.message}
                </div>
                <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                  intent={result.intent.kind} • engine={result.intent.engine} • required_permission=
                  {result.requiredPermission}
                </div>
              </div>
            </div>

            {result.dashboard && (
              <button
                onClick={handleSaveDashboard}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 text-xs cursor-pointer"
              >
                <Bookmark className="w-3.5 h-3.5" />
                Save Dashboard
              </button>
            )}
          </div>

          {saveNotice && <div className="text-xs text-emerald-400">{saveNotice}</div>}

          {result.downloadAction && (
            <div className="flex items-center justify-between p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
              <div className="text-xs text-emerald-200">
                File ready: <span className="font-mono">{result.downloadAction.filenameHint}</span>
              </div>
              <button
                onClick={() =>
                  downloadWithAuth(result.downloadAction!.url, result.downloadAction!.filenameHint)
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Download Now
              </button>
            </div>
          )}

          {result.uploadTrigger?.openUploadModal && (
            <div className="flex items-center justify-between p-4 rounded-xl bg-indigo-500/10 border border-indigo-500/30">
              <div className="text-xs text-indigo-200">
                Ready to import bulk inventory via Excel (.xlsx / .csv)
              </div>
              <button
                onClick={onNavigateExcel}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Open Excel Uploader
              </button>
            </div>
          )}

          {result.dashboard && <DashboardRenderer spec={result.dashboard} />}

          {result.data !== undefined && !result.dashboard ? (
            <pre className="bg-slate-950 border border-slate-800 rounded-xl p-4 text-xs text-slate-300 overflow-x-auto max-h-80">
              {JSON.stringify(result.data, null, 2)}
            </pre>
          ) : null}
        </div>
      )}

      {/* Saved Dashboards */}
      {savedDashboards.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <LayoutDashboard className="w-4 h-4 text-indigo-400" />
            Saved Prompt Dashboards ({savedDashboards.length})
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {savedDashboards.map((d) => (
              <button
                key={d.id}
                onClick={() => runPrompt(d.prompt)}
                className="text-left p-4 rounded-xl bg-slate-900 border border-slate-800 hover:border-indigo-500/50 transition cursor-pointer"
              >
                <div className="text-sm font-semibold text-white">{d.title}</div>
                <div className="text-xs text-slate-400 mt-1 line-clamp-1">Prompt: "{d.prompt}"</div>
                <div className="text-[10px] text-slate-500 mt-2">
                  By {d.created_by} • Click to regenerate live
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
