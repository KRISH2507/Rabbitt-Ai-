import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config();

const isVercelRuntime = Boolean(
  process.env.VERCEL || process.env.VERCEL_URL || process.cwd().startsWith('/var/task')
);
const rawBackendUrl = process.env.BACKEND_URL || '';
const resolvedBackendUrl =
  isVercelRuntime && (!rawBackendUrl || /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(rawBackendUrl))
    ? process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : 'http://localhost:4000'
    : rawBackendUrl || 'http://localhost:4000';

export const mcpConfig = {
  backendUrl: resolvedBackendUrl.replace(/\/$/, ''),
  agentKey: process.env.AGENT_KEY || 'agt_inventory_ops',
  agentSecret: process.env.AGENT_SECRET || 'operator-secret-2026',
  mcpAuthToken: process.env.MCP_AUTH_TOKEN || 'mcp-gateway-dev-token-2026',
  port: Number(process.env.MCP_PORT || 4001),
};

class BackendAgentClient {
  private token: string | null = null;
  private expiresAt = 0;

  async authenticate(force = false): Promise<string> {
    if (!force && this.token && Date.now() < this.expiresAt) {
      return this.token;
    }
    const res = await fetch(`${mcpConfig.backendUrl}/agent/v1/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-mcp-client': 'true',
      },
      body: JSON.stringify({
        agent_key: mcpConfig.agentKey,
        agent_secret: mcpConfig.agentSecret,
      }),
    });

    const data = (await res.json()) as { access_token?: string; error?: string };
    if (!res.ok || !data.access_token) {
      throw new Error(`Agent login failed: ${data.error || res.status}`);
    }

    this.token = data.access_token;
    this.expiresAt = Date.now() + 90 * 60 * 1000;
    return this.token;
  }

  async request(method: string, apiPath: string, body?: unknown): Promise<unknown> {
    const token = await this.authenticate();
    const doFetch = (bearer: string) =>
      fetch(`${mcpConfig.backendUrl}${apiPath}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${bearer}`,
          'x-mcp-client': 'true',
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });

    let res = await doFetch(token);
    if (res.status === 401) {
      const freshToken = await this.authenticate(true);
      res = await doFetch(freshToken);
    }

    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(JSON.stringify(payload));
    }
    return payload;
  }
}

export const agentClient = new BackendAgentClient();

function textResult(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  };
}

function errorResult(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `MCP Tool Error: ${msg}` }],
  };
}

export function createInventoryMcpServer(): McpServer {
  const server = new McpServer({
    name: 'blackberrys-inventory-mcp',
    version: '1.0.0',
  });

  // Resources
  server.resource('manifest', 'inventory://manifest', async (uri) => {
    const res = await fetch(`${mcpConfig.backendUrl}/agent/v1/manifest`);
    const text = await res.text();
    return {
      contents: [{ uri: uri.href, mimeType: 'application/json', text }],
    };
  });

  server.resource('low-stock', 'inventory://low-stock', async (uri) => {
    const data = await agentClient.request('GET', '/agent/v1/inventory/low-stock');
    return {
      contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }],
    };
  });

  const registerTool = (
    name: string,
    description: string,
    schema: Record<string, z.ZodTypeAny>,
    handler: (args: Record<string, unknown>) => Promise<{
      content: Array<{ type: 'text'; text: string }>;
      isError?: boolean;
    }>
  ) => {
    (server.tool as (...a: unknown[]) => unknown)(name, description, schema, handler);
  };

  // Tools
  registerTool(
    'agent_whoami',
    'Verify the authenticated AI agent identity, RBAC role, and granted scopes.',
    {},
    async () => {
      try {
        return textResult(await agentClient.request('GET', '/agent/v1/whoami'));
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  registerTool(
    'list_catalog',
    'List Blackberrys products and variants in structured JSON format with optional filters.',
    {
      search: z.string().optional().describe('Search keyword in product title or category'),
      category: z.string().optional().describe('Category e.g. Formal Shirts, Blazers, Trousers, Suits'),
      limit: z.number().int().min(1).max(100).optional().describe('Max products to return'),
    },
    async ({ search, category, limit }) => {
      try {
        const qs = new URLSearchParams();
        if (typeof search === 'string' && search) qs.set('search', search);
        if (typeof category === 'string' && category) qs.set('category', category);
        if (typeof limit === 'number') qs.set('limit', String(limit));
        return textResult(await agentClient.request('GET', `/agent/v1/catalog?${qs.toString()}`));
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  registerTool(
    'get_product_details',
    'Get detailed product info, variants, and sales velocity by product ID or SKU.',
    {
      idOrSku: z.string().describe('Product ID or SKU string'),
    },
    async ({ idOrSku }) => {
      try {
        return textResult(
          await agentClient.request('GET', `/agent/v1/catalog/${encodeURIComponent(String(idOrSku))}`)
        );
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  registerTool(
    'get_inventory_status',
    'Inspect SKU-level stock counts, warehouse locations, reorder points, and margins.',
    {
      search: z.string().optional(),
      warehouse: z.string().optional().describe('Gurugram-HQ, Mumbai-West, or Bengaluru-South'),
      lowStockOnly: z.boolean().optional(),
    },
    async ({ search, warehouse, lowStockOnly }) => {
      try {
        const qs = new URLSearchParams();
        if (typeof search === 'string' && search) qs.set('search', search);
        if (typeof warehouse === 'string' && warehouse) qs.set('warehouse', warehouse);
        if (lowStockOnly) qs.set('low_stock', 'true');
        return textResult(await agentClient.request('GET', `/agent/v1/inventory?${qs.toString()}`));
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  registerTool(
    'get_low_stock_alerts',
    'Return all SKUs currently at or below their reorder point.',
    {},
    async () => {
      try {
        return textResult(await agentClient.request('GET', '/agent/v1/inventory/low-stock'));
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  registerTool(
    'get_sales_analytics',
    'Return aggregated KPIs, revenue by category, channel mix, warehouse valuation, and top SKUs.',
    {},
    async () => {
      try {
        return textResult(await agentClient.request('GET', '/agent/v1/analytics/summary'));
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  registerTool(
    'adjust_stock',
    'Adjust stock quantity for a SKU (requires inventory:write scope). Provide delta or absoluteQty.',
    {
      sku: z.string().describe('Target SKU code'),
      delta: z.number().int().optional().describe('Relative change e.g. +20 or -5'),
      absoluteQty: z.number().int().nonnegative().optional().describe('Exact new stock count'),
      reason: z.string().optional().describe('Audit reason for adjustment'),
    },
    async ({ sku, delta, absoluteQty, reason }) => {
      try {
        return textResult(
          await agentClient.request('POST', '/agent/v1/inventory/adjust', {
            sku,
            delta,
            absoluteQty,
            reason,
          })
        );
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  registerTool(
    'create_product',
    'Create a new D2C product and initial SKU (requires catalog:write scope).',
    {
      title: z.string(),
      category: z.string(),
      sku: z.string(),
      price: z.number().nonnegative(),
      stockQty: z.number().int().nonnegative().optional(),
      warehouse: z.string().optional(),
    },
    async (input) => {
      try {
        return textResult(await agentClient.request('POST', '/agent/v1/products', input));
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  registerTool(
    'update_product',
    'Update product title, price, status, or stock by product ID or SKU (requires catalog:write scope).',
    {
      idOrSku: z.string(),
      price: z.number().nonnegative().optional(),
      stockQty: z.number().int().nonnegative().optional(),
      status: z.enum(['active', 'draft', 'archived']).optional(),
    },
    async ({ idOrSku, ...updates }) => {
      try {
        return textResult(
          await agentClient.request(
            'PATCH',
            `/agent/v1/products/${encodeURIComponent(String(idOrSku))}`,
            updates
          )
        );
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  registerTool(
    'delete_product',
    'Delete a product from catalog and inventory (requires catalog:delete scope — agent_admin only).',
    {
      idOrSku: z.string(),
    },
    async ({ idOrSku }) => {
      try {
        return textResult(
          await agentClient.request(
            'DELETE',
            `/agent/v1/products/${encodeURIComponent(String(idOrSku))}`
          )
        );
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  return server;
}
