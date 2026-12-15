import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createInventoryMcpServer, mcpConfig } from './server';

const app = express();
app.use(cors());
app.use(express.json());

function requireMcpGatewayAuth(req: Request, res: Response, next: NextFunction): void {
  if (!mcpConfig.mcpAuthToken) {
    next();
    return;
  }
  const auth = req.headers.authorization;
  if (!auth || auth !== `Bearer ${mcpConfig.mcpAuthToken}`) {
    res.status(401).json({
      error: 'Unauthorized MCP Gateway access. Provide valid Bearer MCP_AUTH_TOKEN.',
    });
    return;
  }
  next();
}

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'blackberrys-mcp-server',
    backend_url: mcpConfig.backendUrl,
    agent_key: mcpConfig.agentKey,
  });
});

app.post('/mcp', requireMcpGatewayAuth, async (req, res) => {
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
});

app.listen(mcpConfig.port, () => {
  console.log(`Blackberrys MCP Streamable HTTP Server listening on http://localhost:${mcpConfig.port}/mcp`);
});
