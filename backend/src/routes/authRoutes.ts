import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getDb } from '../db/client';
import {
  AGENT_ROLE_SCOPES,
  AgentRole,
  HUMAN_ROLE_PERMISSIONS,
  HumanRole,
  requireHumanAuth,
  requireHumanPermission,
  signHumanToken,
} from '../middleware/auth';
import { logAudit } from '../services/audit';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRouter.post('/auth/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email and password required' });
    return;
  }

  const db = getDb();
  const user = db.get<{
    id: number;
    email: string;
    name: string;
    password_hash: string;
    role: HumanRole;
  }>(`SELECT id, email, name, password_hash, role FROM users WHERE LOWER(email) = LOWER(?)`, parsed.data.email);

  if (!user || !bcrypt.compareSync(parsed.data.password, user.password_hash)) {
    logAudit({
      actorType: 'human',
      actorId: parsed.data.email,
      actorRole: 'anonymous',
      action: 'auth:login',
      resource: '/api/auth/login',
      status: 'denied',
    });
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  const token = signHumanToken(user);
  logAudit({
    actorType: 'human',
    actorId: user.email,
    actorRole: user.role,
    action: 'auth:login',
    resource: '/api/auth/login',
    status: 'allowed',
  });

  res.json({
    access_token: token,
    token_type: 'Bearer',
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      permissions: HUMAN_ROLE_PERMISSIONS[user.role],
    },
  });
});

authRouter.get('/auth/me', requireHumanAuth, (req, res) => {
  res.json({ user: req.human });
});

authRouter.get('/agents', requireHumanAuth, requireHumanPermission('catalog:read'), (_req, res) => {
  const db = getDb();
  const agents = db.all<Record<string, unknown>>(
    `SELECT id, name, agent_key, role, scopes, description, is_active, last_login_at, created_at
     FROM agents ORDER BY id ASC`
  );
  res.json({
    agents: agents.map((a) => ({
      ...a,
      scopes: JSON.parse(String(a.scopes || '[]')),
      is_active: Boolean(a.is_active),
    })),
  });
});

const createAgentSchema = z.object({
  name: z.string().min(2),
  agent_key: z.string().min(4).regex(/^[a-zA-Z0-9_-]+$/),
  agent_secret: z.string().min(8),
  role: z.enum(['agent_reader', 'agent_operator', 'agent_admin']),
  description: z.string().optional(),
});

authRouter.post('/agents', requireHumanAuth, requireHumanPermission('agents:manage'), (req, res) => {
  const parsed = createAgentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid agent payload', details: parsed.error.flatten() });
    return;
  }

  const db = getDb();
  const existing = db.get<{ id: number }>(
    `SELECT id FROM agents WHERE agent_key = ?`,
    parsed.data.agent_key
  );
  if (existing) {
    res.status(409).json({ error: `Agent key '${parsed.data.agent_key}' already exists` });
    return;
  }

  const hash = bcrypt.hashSync(parsed.data.agent_secret, 10);
  const scopes = AGENT_ROLE_SCOPES[parsed.data.role as AgentRole];
  const result = db.run(
    `INSERT INTO agents (name, agent_key, secret_hash, role, scopes, description)
     VALUES (?, ?, ?, ?, ?, ?)`,
    parsed.data.name,
    parsed.data.agent_key,
    hash,
    parsed.data.role,
    JSON.stringify(scopes),
    parsed.data.description || ''
  );

  logAudit({
    actorType: 'human',
    actorId: req.human!.email,
    actorRole: req.human!.role,
    action: 'agents:create',
    resource: `/api/agents/${parsed.data.agent_key}`,
    details: { role: parsed.data.role },
    status: 'allowed',
  });

  res.status(201).json({
    agent: {
      id: Number(result.lastInsertRowid),
      name: parsed.data.name,
      agent_key: parsed.data.agent_key,
      role: parsed.data.role,
      scopes,
      description: parsed.data.description || '',
      is_active: true,
    },
  });
});

authRouter.patch('/agents/:id/toggle', requireHumanAuth, requireHumanPermission('agents:manage'), (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const agent = db.get<{ id: number; agent_key: string; is_active: number }>(
    `SELECT id, agent_key, is_active FROM agents WHERE id = ?`,
    id
  );
  if (!agent) {
    res.status(404).json({ error: 'Agent not found' });
    return;
  }
  const nextActive = agent.is_active ? 0 : 1;
  db.run(`UPDATE agents SET is_active = ? WHERE id = ?`, nextActive, id);

  logAudit({
    actorType: 'human',
    actorId: req.human!.email,
    actorRole: req.human!.role,
    action: nextActive ? 'agents:enable' : 'agents:disable',
    resource: `/api/agents/${agent.agent_key}`,
    status: 'allowed',
  });

  res.json({ id, is_active: Boolean(nextActive) });
});

authRouter.get('/audit-logs', requireHumanAuth, requireHumanPermission('catalog:read'), (req, res) => {
  const db = getDb();
  const actorType = typeof req.query.actor_type === 'string' ? req.query.actor_type : undefined;
  const limit = Math.min(Number(req.query.limit || 80), 300);

  const logs = actorType && actorType !== 'all'
    ? db.all<Record<string, unknown>>(
        `SELECT * FROM audit_logs WHERE actor_type = ? ORDER BY id DESC LIMIT ?`,
        actorType,
        limit
      )
    : db.all<Record<string, unknown>>(
        `SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?`,
        limit
      );

  res.json({
    logs: logs.map((l) => ({
      ...l,
      details: JSON.parse(String(l.details_json || '{}')),
    })),
  });
});
