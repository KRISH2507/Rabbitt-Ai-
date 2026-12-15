import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { logAudit } from '../services/audit';

export type HumanRole = 'admin' | 'inventory_manager' | 'analyst';
export type AgentRole = 'agent_reader' | 'agent_operator' | 'agent_admin';

export type Permission =
  | 'catalog:read'
  | 'catalog:write'
  | 'catalog:delete'
  | 'inventory:read'
  | 'inventory:write'
  | 'sales:read'
  | 'analytics:read'
  | 'excel:import'
  | 'excel:export'
  | 'prompt:read'
  | 'prompt:write'
  | 'prompt:dashboard'
  | 'agents:manage'
  | 'audit:read';

export const HUMAN_ROLE_PERMISSIONS: Record<HumanRole, Permission[]> = {
  admin: [
    'catalog:read',
    'catalog:write',
    'catalog:delete',
    'inventory:read',
    'inventory:write',
    'sales:read',
    'analytics:read',
    'excel:import',
    'excel:export',
    'prompt:read',
    'prompt:write',
    'prompt:dashboard',
    'agents:manage',
    'audit:read',
  ],
  inventory_manager: [
    'catalog:read',
    'catalog:write',
    'inventory:read',
    'inventory:write',
    'sales:read',
    'analytics:read',
    'excel:import',
    'excel:export',
    'prompt:read',
    'prompt:write',
    'prompt:dashboard',
    'audit:read',
  ],
  analyst: [
    'catalog:read',
    'inventory:read',
    'sales:read',
    'analytics:read',
    'excel:export',
    'prompt:read',
    'prompt:dashboard',
  ],
};

export const AGENT_ROLE_SCOPES: Record<AgentRole, Permission[]> = {
  agent_reader: ['catalog:read', 'inventory:read', 'sales:read', 'analytics:read'],
  agent_operator: [
    'catalog:read',
    'catalog:write',
    'inventory:read',
    'inventory:write',
    'sales:read',
    'analytics:read',
  ],
  agent_admin: [
    'catalog:read',
    'catalog:write',
    'catalog:delete',
    'inventory:read',
    'inventory:write',
    'sales:read',
    'analytics:read',
  ],
};

export interface HumanPrincipal {
  type: 'human';
  id: number;
  email: string;
  name: string;
  role: HumanRole;
  permissions: Permission[];
}

export interface AgentPrincipal {
  type: 'agent';
  id: number;
  agentKey: string;
  name: string;
  role: AgentRole;
  scopes: Permission[];
  viaMcp?: boolean;
}

declare global {
  namespace Express {
    interface Request {
      human?: HumanPrincipal;
      agent?: AgentPrincipal;
    }
  }
}

export function signHumanToken(user: {
  id: number;
  email: string;
  name: string;
  role: HumanRole;
}): string {
  const payload = {
    type: 'human',
    sub: String(user.id),
    email: user.email,
    name: user.name,
    role: user.role,
  };
  return jwt.sign(payload, config.jwtSecret, {
    expiresIn: config.humanTokenExpiry as jwt.SignOptions['expiresIn'],
  });
}

export function signAgentToken(agent: {
  id: number;
  agent_key: string;
  name: string;
  role: AgentRole;
  scopes: Permission[];
}): string {
  const payload = {
    type: 'agent',
    sub: String(agent.id),
    agentKey: agent.agent_key,
    name: agent.name,
    role: agent.role,
    scopes: agent.scopes,
  };
  return jwt.sign(payload, config.agentJwtSecret, {
    expiresIn: config.agentTokenExpiry as jwt.SignOptions['expiresIn'],
  });
}

export function requireHumanAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  const queryToken = typeof req.query.token === 'string' ? req.query.token : undefined;
  const rawToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : queryToken;

  if (!rawToken) {
    res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
    return;
  }

  try {
    const decoded = jwt.verify(rawToken, config.jwtSecret) as {
      type: string;
      sub: string;
      email: string;
      name: string;
      role: HumanRole;
    };
    if (decoded.type !== 'human' || !HUMAN_ROLE_PERMISSIONS[decoded.role]) {
      res.status(401).json({ error: 'Invalid human token', code: 'INVALID_TOKEN' });
      return;
    }
    req.human = {
      type: 'human',
      id: Number(decoded.sub),
      email: decoded.email,
      name: decoded.name,
      role: decoded.role,
      permissions: HUMAN_ROLE_PERMISSIONS[decoded.role],
    };
    next();
  } catch {
    res.status(401).json({ error: 'Expired or invalid token', code: 'INVALID_TOKEN' });
  }
}

export function requireHumanPermission(permission: Permission) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.human) {
      res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
      return;
    }
    if (!req.human.permissions.includes(permission)) {
      logAudit({
        actorType: 'human',
        actorId: req.human.email,
        actorRole: req.human.role,
        action: permission,
        resource: req.originalUrl,
        details: { method: req.method, reason: 'Missing required permission' },
        status: 'denied',
      });
      res.status(403).json({
        error: `RBAC Denied: role '${req.human.role}' lacks permission '${permission}'`,
        code: 'RBAC_FORBIDDEN',
        required_permission: permission,
        role: req.human.role,
      });
      return;
    }
    next();
  };
}

export function requireAgentAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Agent Bearer token required. Obtain one via POST /agent/v1/auth/login',
      code: 'AGENT_UNAUTHORIZED',
    });
    return;
  }
  const token = authHeader.slice(7);
  try {
    const decoded = jwt.verify(token, config.agentJwtSecret) as {
      type: string;
      sub: string;
      agentKey: string;
      name: string;
      role: AgentRole;
      scopes: Permission[];
    };
    if (decoded.type !== 'agent' || !AGENT_ROLE_SCOPES[decoded.role]) {
      res.status(401).json({ error: 'Invalid agent token', code: 'AGENT_INVALID_TOKEN' });
      return;
    }
    const viaMcp = req.headers['x-mcp-client'] === 'true';
    req.agent = {
      type: 'agent',
      id: Number(decoded.sub),
      agentKey: decoded.agentKey,
      name: decoded.name,
      role: decoded.role,
      scopes: decoded.scopes || AGENT_ROLE_SCOPES[decoded.role],
      viaMcp,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Expired or invalid agent token', code: 'AGENT_INVALID_TOKEN' });
  }
}

export function requireAgentScope(scope: Permission) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.agent) {
      res.status(401).json({ error: 'Agent authentication required', code: 'AGENT_UNAUTHORIZED' });
      return;
    }
    if (!req.agent.scopes.includes(scope)) {
      logAudit({
        actorType: req.agent.viaMcp ? 'mcp' : 'agent',
        actorId: req.agent.agentKey,
        actorRole: req.agent.role,
        action: scope,
        resource: req.originalUrl,
        details: { method: req.method, reason: 'Agent lacks required scope' },
        status: 'denied',
      });
      res.status(403).json({
        error: `Agent RBAC Denied: '${req.agent.agentKey}' (${req.agent.role}) lacks scope '${scope}'`,
        code: 'AGENT_RBAC_FORBIDDEN',
        required_scope: scope,
        agent_role: req.agent.role,
        granted_scopes: req.agent.scopes,
      });
      return;
    }
    next();
  };
}
