import { Router, Request } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { config } from '../config';
import { getDb } from '../db/client';
import {
  AgentRole,
  Permission,
  requireAgentAuth,
  requireAgentScope,
  signAgentToken,
} from '../middleware/auth';
import { logAudit } from '../services/audit';
import {
  adjustVariantStock,
  createProductWithVariant,
  deleteProduct,
  getAnalyticsOverview,
  getProductByIdOrSku,
  listGroupedCatalog,
  listInventoryItems,
  listSalesOrders,
  updateProductOrVariant,
} from '../services/inventoryService';

export const agentRouter = Router();

function agentEnvelope(req: Request, data: unknown, meta: Record<string, unknown> = {}) {
  return {
    schema_version: '1.0',
    brand: config.brandName,
    source_url: config.brandUrl,
    timestamp: new Date().toISOString(),
    agent_context: req.agent
      ? {
          agent_key: req.agent.agentKey,
          name: req.agent.name,
          role: req.agent.role,
          scopes: req.agent.scopes,
          via_mcp: Boolean(req.agent.viaMcp),
        }
      : null,
    meta,
    data,
    links: {
      self: req.originalUrl,
      manifest: '/agent/v1/manifest',
    },
  };
}

function actorKind(req: Request): 'agent' | 'mcp' {
  return req.agent?.viaMcp ? 'mcp' : 'agent';
}

// Public Agentic Site Discovery Manifest
agentRouter.get('/manifest', (req, res) => {
  const baseUrl = `${req.protocol}://${req.get('host')}`;
  res.json({
    schema_version: '1.0',
    platform: 'Blackberrys Agentic Inventory Control Plane',
    brand: config.brandName,
    brand_url: config.brandUrl,
    auth: {
      type: 'bearer_jwt',
      login_endpoint: `${baseUrl}/agent/v1/auth/login`,
      method: 'POST',
      body_schema: { agent_key: 'string', agent_secret: 'string' },
      roles: {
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
      },
    },
    endpoints: [
      { method: 'GET', path: '/agent/v1/whoami', scope: 'authenticated', description: 'Verify agent token and scopes' },
      { method: 'GET', path: '/agent/v1/catalog', scope: 'catalog:read', description: 'Structured product & variant catalog JSON' },
      { method: 'GET', path: '/agent/v1/catalog/:idOrSku', scope: 'catalog:read', description: 'Single product & sales velocity JSON' },
      { method: 'GET', path: '/agent/v1/inventory', scope: 'inventory:read', description: 'SKU-level inventory, warehouse & margin JSON' },
      { method: 'GET', path: '/agent/v1/inventory/low-stock', scope: 'inventory:read', description: 'SKUs at or below reorder point' },
      { method: 'GET', path: '/agent/v1/sales', scope: 'sales:read', description: 'Sales ledger JSON' },
      { method: 'GET', path: '/agent/v1/analytics/summary', scope: 'analytics:read', description: 'Aggregated KPIs, category & channel metrics' },
      { method: 'POST', path: '/agent/v1/inventory/adjust', scope: 'inventory:write', description: 'Adjust SKU stock by delta or absoluteQty' },
      { method: 'POST', path: '/agent/v1/products', scope: 'catalog:write', description: 'Create new product and initial SKU' },
      { method: 'PATCH', path: '/agent/v1/products/:idOrSku', scope: 'catalog:write', description: 'Update product/SKU metadata, price, or status' },
      { method: 'DELETE', path: '/agent/v1/products/:idOrSku', scope: 'catalog:delete', description: 'Delete product (agent_admin only)' },
    ],
  });
});

// Agent Login
const agentLoginSchema = z.object({
  agent_key: z.string().min(2),
  agent_secret: z.string().min(2),
});

agentRouter.post('/auth/login', (req, res) => {
  const parsed = agentLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'agent_key and agent_secret are required' });
    return;
  }

  const db = getDb();
  const agent = db.get<{
    id: number;
    name: string;
    agent_key: string;
    secret_hash: string;
    role: AgentRole;
    scopes: string;
    is_active: number;
  }>(
    `SELECT id, name, agent_key, secret_hash, role, scopes, is_active
     FROM agents WHERE agent_key = ?`,
    parsed.data.agent_key
  );

  if (!agent || !bcrypt.compareSync(parsed.data.agent_secret, agent.secret_hash)) {
    logAudit({
      actorType: req.headers['x-mcp-client'] === 'true' ? 'mcp' : 'agent',
      actorId: parsed.data.agent_key,
      actorRole: 'unknown',
      action: 'agent:login',
      resource: '/agent/v1/auth/login',
      status: 'denied',
    });
    res.status(401).json({ error: 'Invalid agent credentials', code: 'AGENT_AUTH_FAILED' });
    return;
  }

  if (!agent.is_active) {
    res.status(403).json({ error: 'Agent credential is disabled by admin', code: 'AGENT_DISABLED' });
    return;
  }

  const scopes = JSON.parse(agent.scopes || '[]') as Permission[];
  const token = signAgentToken({
    id: agent.id,
    agent_key: agent.agent_key,
    name: agent.name,
    role: agent.role,
    scopes,
  });

  db.run(`UPDATE agents SET last_login_at = datetime('now') WHERE id = ?`, agent.id);
  logAudit({
    actorType: req.headers['x-mcp-client'] === 'true' ? 'mcp' : 'agent',
    actorId: agent.agent_key,
    actorRole: agent.role,
    action: 'agent:login',
    resource: '/agent/v1/auth/login',
    status: 'allowed',
  });

  res.json({
    access_token: token,
    token_type: 'Bearer',
    expires_in: config.agentTokenExpiry,
    agent: {
      id: agent.id,
      name: agent.name,
      agent_key: agent.agent_key,
      role: agent.role,
      scopes,
    },
  });
});

// Protected Agentic JSON Endpoints
agentRouter.use(requireAgentAuth);

agentRouter.get('/whoami', (req, res) => {
  res.json(agentEnvelope(req, req.agent));
});

agentRouter.get('/catalog', requireAgentScope('catalog:read'), (req, res) => {
  const result = listGroupedCatalog({
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    category: typeof req.query.category === 'string' ? req.query.category : undefined,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    limit: req.query.limit ? Number(req.query.limit) : 50,
    offset: req.query.offset ? Number(req.query.offset) : 0,
  });

  logAudit({
    actorType: actorKind(req),
    actorId: req.agent!.agentKey,
    actorRole: req.agent!.role,
    action: 'catalog:read',
    resource: '/agent/v1/catalog',
    details: { count: result.products.length },
    status: 'allowed',
  });

  res.json(agentEnvelope(req, result.products, { total: result.total, count: result.products.length }));
});

agentRouter.get('/catalog/:idOrSku', requireAgentScope('catalog:read'), (req, res) => {
  const product = getProductByIdOrSku(String(req.params.idOrSku));
  if (!product) {
    res.status(404).json({ error: 'Product or SKU not found' });
    return;
  }
  logAudit({
    actorType: actorKind(req),
    actorId: req.agent!.agentKey,
    actorRole: req.agent!.role,
    action: 'catalog:read_one',
    resource: `/agent/v1/catalog/${req.params.idOrSku}`,
    status: 'allowed',
  });
  res.json(agentEnvelope(req, product));
});

agentRouter.get('/inventory', requireAgentScope('inventory:read'), (req, res) => {
  const result = listInventoryItems({
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    category: typeof req.query.category === 'string' ? req.query.category : undefined,
    warehouse: typeof req.query.warehouse === 'string' ? req.query.warehouse : undefined,
    lowStockOnly: req.query.low_stock === 'true',
    limit: req.query.limit ? Number(req.query.limit) : 100,
    offset: req.query.offset ? Number(req.query.offset) : 0,
  });

  logAudit({
    actorType: actorKind(req),
    actorId: req.agent!.agentKey,
    actorRole: req.agent!.role,
    action: 'inventory:read',
    resource: '/agent/v1/inventory',
    details: { count: result.items.length },
    status: 'allowed',
  });

  res.json(agentEnvelope(req, result.items, { total: result.total, count: result.items.length }));
});

agentRouter.get('/inventory/low-stock', requireAgentScope('inventory:read'), (req, res) => {
  const result = listInventoryItems({ lowStockOnly: true, limit: 100 });
  logAudit({
    actorType: actorKind(req),
    actorId: req.agent!.agentKey,
    actorRole: req.agent!.role,
    action: 'inventory:low_stock',
    resource: '/agent/v1/inventory/low-stock',
    details: { count: result.items.length },
    status: 'allowed',
  });
  res.json(agentEnvelope(req, result.items, { total: result.total }));
});

agentRouter.get('/sales', requireAgentScope('sales:read'), (req, res) => {
  const orders = listSalesOrders({
    channel: typeof req.query.channel === 'string' ? req.query.channel : undefined,
    category: typeof req.query.category === 'string' ? req.query.category : undefined,
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    limit: req.query.limit ? Number(req.query.limit) : 100,
  });

  logAudit({
    actorType: actorKind(req),
    actorId: req.agent!.agentKey,
    actorRole: req.agent!.role,
    action: 'sales:read',
    resource: '/agent/v1/sales',
    details: { count: orders.length },
    status: 'allowed',
  });

  res.json(agentEnvelope(req, orders, { count: orders.length }));
});

agentRouter.get('/analytics/summary', requireAgentScope('analytics:read'), (req, res) => {
  const overview = getAnalyticsOverview();
  logAudit({
    actorType: actorKind(req),
    actorId: req.agent!.agentKey,
    actorRole: req.agent!.role,
    action: 'analytics:read',
    resource: '/agent/v1/analytics/summary',
    status: 'allowed',
  });
  res.json(agentEnvelope(req, overview));
});

const agentAdjustSchema = z.object({
  sku: z.string().min(2),
  delta: z.number().int().optional(),
  absoluteQty: z.number().int().nonnegative().optional(),
  reason: z.string().optional(),
});

agentRouter.post('/inventory/adjust', requireAgentScope('inventory:write'), (req, res) => {
  const parsed = agentAdjustSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid adjustment payload', details: parsed.error.flatten() });
    return;
  }

  const adj = adjustVariantStock({
    skuOrVariantId: parsed.data.sku,
    delta: parsed.data.delta,
    absoluteQty: parsed.data.absoluteQty,
    reason: parsed.data.reason || `Adjusted by ${req.agent!.agentKey}`,
  });
  if (!adj) {
    res.status(404).json({ error: `SKU '${parsed.data.sku}' not found` });
    return;
  }

  logAudit({
    actorType: actorKind(req),
    actorId: req.agent!.agentKey,
    actorRole: req.agent!.role,
    action: 'inventory:write',
    resource: `/agent/v1/inventory/adjust`,
    details: adj,
    status: 'allowed',
  });

  res.json(agentEnvelope(req, adj));
});

const agentCreateProductSchema = z.object({
  title: z.string().min(2),
  category: z.string().min(2),
  sku: z.string().min(2),
  price: z.number().nonnegative(),
  costPrice: z.number().nonnegative().optional(),
  stockQty: z.number().int().nonnegative().optional(),
  reorderPoint: z.number().int().nonnegative().optional(),
  warehouse: z.string().optional(),
  description: z.string().optional(),
});

agentRouter.post('/products', requireAgentScope('catalog:write'), (req, res) => {
  const parsed = agentCreateProductSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid product payload', details: parsed.error.flatten() });
    return;
  }

  try {
    const product = createProductWithVariant(parsed.data);
    logAudit({
      actorType: actorKind(req),
      actorId: req.agent!.agentKey,
      actorRole: req.agent!.role,
      action: 'catalog:write',
      resource: `/agent/v1/products`,
      details: { sku: parsed.data.sku, title: parsed.data.title },
      status: 'allowed',
    });
    res.status(201).json(agentEnvelope(req, product));
  } catch (err) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'Conflict creating product' });
  }
});

const agentUpdateSchema = z.object({
  title: z.string().min(2).optional(),
  category: z.string().min(2).optional(),
  status: z.enum(['active', 'draft', 'archived']).optional(),
  price: z.number().nonnegative().optional(),
  stockQty: z.number().int().nonnegative().optional(),
  reorderPoint: z.number().int().nonnegative().optional(),
});

agentRouter.patch('/products/:idOrSku', requireAgentScope('catalog:write'), (req, res) => {
  const parsed = agentUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid update payload', details: parsed.error.flatten() });
    return;
  }
  const updated = updateProductOrVariant(String(req.params.idOrSku), parsed.data);
  if (!updated) {
    res.status(404).json({ error: 'Product or SKU not found' });
    return;
  }
  logAudit({
    actorType: actorKind(req),
    actorId: req.agent!.agentKey,
    actorRole: req.agent!.role,
    action: 'catalog:write',
    resource: `/agent/v1/products/${req.params.idOrSku}`,
    details: parsed.data,
    status: 'allowed',
  });
  res.json(agentEnvelope(req, updated));
});

agentRouter.delete('/products/:idOrSku', requireAgentScope('catalog:delete'), (req, res) => {
  const result = deleteProduct(String(req.params.idOrSku));
  if (!result.deleted) {
    res.status(404).json({ error: 'Product or SKU not found' });
    return;
  }
  logAudit({
    actorType: actorKind(req),
    actorId: req.agent!.agentKey,
    actorRole: req.agent!.role,
    action: 'catalog:delete',
    resource: `/agent/v1/products/${req.params.idOrSku}`,
    details: { title: result.title },
    status: 'allowed',
  });
  res.json(agentEnvelope(req, result));
});
