import express, { Request, Response } from 'express';
import cors from 'cors';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createInventoryMcpServer, mcpConfig } from './server';

export function isMcpAuthorized(req: Request): boolean {
  if (!mcpConfig.mcpAuthToken) return true;
  const auth = req.headers.authorization;
  return Boolean(auth && auth === `Bearer ${mcpConfig.mcpAuthToken}`);
}

export async function handleMcpPost(req: Request, res: Response): Promise<void> {
  if (!isMcpAuthorized(req)) {
    res.status(401).json({
      error: 'Unauthorized MCP Gateway access. Provide valid Bearer MCP_AUTH_TOKEN.',
    });
    return;
  }

  try {
    const server = createInventoryMcpServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    res.on('close', () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('MCP HTTP error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal MCP server error' });
    }
  }
}

export function getMcpHealthPayload() {
  return {
    status: 'ok',
    service: 'blackberrys-mcp-server',
    backend_url: mcpConfig.backendUrl,
    agent_key: mcpConfig.agentKey,
    endpoint: '/mcp',
  };
}

export function createMcpExpressApp() {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.use((req, _res, next) => {
    const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_URL || process.cwd().startsWith('/var/task'));
    if (
      isVercel &&
      req.headers.host &&
      /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(mcpConfig.backendUrl)
    ) {
      const proto = (req.headers['x-forwarded-proto'] as string) || 'https';
      mcpConfig.backendUrl = `${proto}://${req.headers.host}`;
    }
    next();
  });

  app.get(['/health', '/mcp'], (_req, res) => {
    res.json(getMcpHealthPayload());
  });

  app.post('/mcp', (req, res) => {
    void handleMcpPost(req, res);
  });

  return app;
}
