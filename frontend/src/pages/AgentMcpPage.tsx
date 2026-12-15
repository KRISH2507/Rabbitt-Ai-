import React, { useEffect, useState } from 'react';
import { Bot, KeyRound, Play, Terminal, ShieldCheck, Activity, Plus } from 'lucide-react';
import { API_BASE, apiFetch } from '../api';
import { AgentRecord, AuditLog, User } from '../types';

interface Props {
  user: User;
}

const PRESET_AGENTS = [
  {
    label: 'Reader Agent (Read-Only)',
    agent_key: 'agt_catalog_reader',
    agent_secret: 'reader-secret-2026',
  },
  {
    label: 'Operator Agent (Read + Write)',
    agent_key: 'agt_inventory_ops',
    agent_secret: 'operator-secret-2026',
  },
  {
    label: 'Admin Agent (Full + Delete)',
    agent_key: 'agt_super_admin',
    agent_secret: 'superadmin-secret-2026',
  },
];

export const AgentMcpPage: React.FC<Props> = ({ user }) => {
  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [agentKey, setAgentKey] = useState('agt_catalog_reader');
  const [agentSecret, setAgentSecret] = useState('reader-secret-2026');
  const [agentToken, setAgentToken] = useState('');
  const [agentAuthInfo, setAgentAuthInfo] = useState<Record<string, unknown> | null>(null);
  const [endpointResponse, setEndpointResponse] = useState<{
    status: number;
    endpoint: string;
    body: unknown;
  } | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [newAgent, setNewAgent] = useState({
    name: '',
    agent_key: '',
    agent_secret: '',
    role: 'agent_reader',
    description: '',
  });
  const [errMsg, setErrMsg] = useState('');

  const canManageAgents = user.permissions.includes('agents:manage');

  async function loadAll() {
    try {
      const [aRes, lRes] = await Promise.all([
        apiFetch<{ agents: AgentRecord[] }>('/api/agents'),
        apiFetch<{ logs: AuditLog[] }>('/api/audit-logs?limit=40'),
      ]);
      setAgents(aRes.agents);
      setLogs(lRes.logs);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function loginAgent() {
    setErrMsg('');
    try {
      const res = await fetch(`${API_BASE}/agent/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agent_key: agentKey, agent_secret: agentSecret }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Agent login failed');
      setAgentToken(data.access_token);
      setAgentAuthInfo(data.agent);
      loadAll();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Agent auth error');
    }
  }

  async function callAgentEndpoint(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    body?: Record<string, unknown>
  ) {
    setErrMsg('');
    try {
      const res = await fetch(`${API_BASE}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(agentToken ? { Authorization: `Bearer ${agentToken}` } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const data = await res.json().catch(() => ({}));
      setEndpointResponse({ status: res.status, endpoint: `${method} ${path}`, body: data });
      loadAll();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Call failed');
    }
  }

  async function handleCreateAgent(e: React.FormEvent) {
    e.preventDefault();
    setErrMsg('');
    try {
      await apiFetch('/api/agents', {
        method: 'POST',
        body: JSON.stringify(newAgent),
      });
      setShowCreate(false);
      setNewAgent({ name: '', agent_key: '', agent_secret: '', role: 'agent_reader', description: '' });
      loadAll();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Create agent failed');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <Bot className="w-5 h-5 text-indigo-400" />
            Agentic JSON Control Plane & MCP Auth
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Test AI Agent login, inspect <code className="text-indigo-300">/agent/v1/*</code> JSON payloads, verify strict RBAC enforcement, and review live MCP/Agent audit logs.
          </p>
        </div>
        {canManageAgents && (
          <button
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Register New Agent
          </button>
        )}
      </div>

      {/* Registered Agents */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {agents.map((a) => (
          <div key={a.id} className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold text-white">{a.name}</div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                {a.role}
              </span>
            </div>
            <div className="text-xs font-mono text-emerald-400">{a.agent_key}</div>
            <p className="text-[11px] text-slate-400">{a.description}</p>
            <div className="flex flex-wrap gap-1 pt-1">
              {a.scopes.map((s) => (
                <span key={s} className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-950 text-slate-300 border border-slate-800">
                  {s}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Interactive Agent Login & JSON Playground */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="text-sm font-semibold text-white flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-emerald-400" />
            1. Authenticate AI Agent (<code className="text-indigo-300">POST /agent/v1/auth/login</code>)
          </div>

          <div className="flex flex-wrap gap-2">
            {PRESET_AGENTS.map((p) => (
              <button
                key={p.agent_key}
                type="button"
                onClick={() => {
                  setAgentKey(p.agent_key);
                  setAgentSecret(p.agent_secret);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer ${
                  agentKey === p.agent_key
                    ? 'bg-indigo-600/20 border-indigo-500 text-indigo-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <input
              value={agentKey}
              onChange={(e) => setAgentKey(e.target.value)}
              placeholder="agent_key"
              className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white font-mono"
            />
            <input
              value={agentSecret}
              onChange={(e) => setAgentSecret(e.target.value)}
              placeholder="agent_secret"
              className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white font-mono"
            />
          </div>

          <button
            onClick={loginAgent}
            className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer"
          >
            Obtain Scoped Agent JWT
          </button>

          {agentAuthInfo && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                Authenticated as {String(agentAuthInfo.agent_key)} ({String(agentAuthInfo.role)})
              </div>
              <div className="font-mono text-[10px] truncate text-slate-300">
                Bearer {agentToken}
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-slate-800 space-y-2">
            <div className="text-xs font-semibold text-slate-300">2. Call Agentic JSON Endpoints:</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => callAgentEndpoint('GET', '/agent/v1/manifest')}
                className="px-3 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-left text-[11px] font-mono text-slate-200 cursor-pointer flex items-center gap-1.5"
              >
                <Play className="w-3 h-3 text-indigo-400" />
                GET /manifest
              </button>
              <button
                onClick={() => callAgentEndpoint('GET', '/agent/v1/catalog?limit=5')}
                className="px-3 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-left text-[11px] font-mono text-slate-200 cursor-pointer flex items-center gap-1.5"
              >
                <Play className="w-3 h-3 text-indigo-400" />
                GET /catalog
              </button>
              <button
                onClick={() => callAgentEndpoint('GET', '/agent/v1/inventory/low-stock')}
                className="px-3 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-left text-[11px] font-mono text-slate-200 cursor-pointer flex items-center gap-1.5"
              >
                <Play className="w-3 h-3 text-indigo-400" />
                GET /low-stock
              </button>
              <button
                onClick={() =>
                  callAgentEndpoint('POST', '/agent/v1/inventory/adjust', {
                    sku: '8909520551264',
                    delta: 5,
                    reason: 'Agent Playground test',
                  })
                }
                className="px-3 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-amber-500/30 text-left text-[11px] font-mono text-amber-200 cursor-pointer flex items-center gap-1.5"
              >
                <Play className="w-3 h-3 text-amber-400" />
                POST /adjust (+5)
              </button>
              <button
                onClick={() => callAgentEndpoint('DELETE', '/agent/v1/products/NON_EXISTENT_TEST')}
                className="col-span-2 px-3 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-rose-500/30 text-left text-[11px] font-mono text-rose-200 cursor-pointer flex items-center gap-1.5"
              >
                <Play className="w-3 h-3 text-rose-400" />
                DELETE /products/... (Verify RBAC blocks Reader & Operator with 403)
              </button>
            </div>
          </div>

          {errMsg && <div className="text-xs text-rose-400">{errMsg}</div>}
        </div>

        {/* JSON Response Inspector */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div className="text-sm font-semibold text-white flex items-center gap-2">
              <Terminal className="w-4 h-4 text-indigo-400" />
              Live Agent JSON Response
            </div>
            {endpointResponse && (
              <span
                className={`text-xs font-mono px-2 py-0.5 rounded ${
                  endpointResponse.status < 300
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                HTTP {endpointResponse.status} • {endpointResponse.endpoint}
              </span>
            )}
          </div>
          <pre className="flex-1 bg-slate-950 border border-slate-800 rounded-xl p-4 text-[11px] text-emerald-300 font-mono overflow-auto max-h-[380px]">
            {endpointResponse
              ? JSON.stringify(endpointResponse.body, null, 2)
              : '// Click "Obtain Scoped Agent JWT" and invoke any /agent/v1 endpoint to inspect the JSON payload.'}
          </pre>
        </div>
      </div>

      {/* Audit Log */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div className="text-sm font-semibold text-white flex items-center gap-2">
            <Activity className="w-4 h-4 text-indigo-400" />
            Security & RBAC Audit Trail (Human, Prompt, Agent & MCP)
          </div>
          <button onClick={loadAll} className="text-xs text-indigo-300 hover:underline cursor-pointer">
            Refresh Logs
          </button>
        </div>
        <div className="overflow-x-auto max-h-72">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/70 text-slate-400 uppercase sticky top-0">
              <tr>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Identity</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Resource</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {logs.map((l) => (
                <tr key={l.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-2 font-mono uppercase text-[10px] text-indigo-300">
                    {l.actor_type}
                  </td>
                  <td className="px-4 py-2 text-slate-200">{l.actor_id}</td>
                  <td className="px-4 py-2 font-mono text-slate-400">{l.actor_role}</td>
                  <td className="px-4 py-2 font-mono text-slate-300">{l.action}</td>
                  <td className="px-4 py-2 text-slate-400 truncate max-w-xs">{l.resource}</td>
                  <td className="px-4 py-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        l.status === 'allowed'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {l.status}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-slate-500 text-[11px]">{l.created_at}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showCreate && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleCreateAgent}
            className="bg-slate-900 border border-slate-700 rounded-2xl p-6 max-w-md w-full space-y-4 text-xs"
          >
            <h3 className="text-base font-semibold text-white">Register New AI Agent</h3>
            <input
              required
              placeholder="Agent Name (e.g. Shopify Sync Bot)"
              value={newAgent.name}
              onChange={(e) => setNewAgent({ ...newAgent, name: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
            />
            <input
              required
              placeholder="Agent Key (e.g. agt_shopify_sync)"
              value={newAgent.agent_key}
              onChange={(e) => setNewAgent({ ...newAgent, agent_key: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white font-mono"
            />
            <input
              required
              minLength={8}
              placeholder="Agent Secret (min 8 chars)"
              value={newAgent.agent_secret}
              onChange={(e) => setNewAgent({ ...newAgent, agent_secret: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white font-mono"
            />
            <select
              value={newAgent.role}
              onChange={(e) => setNewAgent({ ...newAgent, role: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
            >
              <option value="agent_reader">agent_reader (Read-Only)</option>
              <option value="agent_operator">agent_operator (Read + Write)</option>
              <option value="agent_admin">agent_admin (Full + Delete)</option>
            </select>
            <input
              placeholder="Description"
              value={newAgent.description}
              onChange={(e) => setNewAgent({ ...newAgent, description: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-medium cursor-pointer"
              >
                Create Agent
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
