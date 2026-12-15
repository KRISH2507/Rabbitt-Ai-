import { mcpConfig } from './server';
import { createMcpExpressApp } from './httpHandler';

const app = createMcpExpressApp();

app.listen(mcpConfig.port, () => {
  console.log(`Blackberrys MCP Streamable HTTP Server listening on http://localhost:${mcpConfig.port}/mcp`);
});
