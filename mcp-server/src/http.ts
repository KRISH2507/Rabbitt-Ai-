import { mcpConfig } from './server';
import { createMcpExpressApp } from './httpHandler';

const app = createMcpExpressApp();
export default app;

const isDirectRun =
  !process.env.VERCEL &&
  typeof require !== 'undefined' &&
  typeof module !== 'undefined' &&
  require.main === module;

if (isDirectRun) {
  app.listen(mcpConfig.port, () => {
    console.log(`Blackberrys MCP Streamable HTTP Server listening on http://localhost:${mcpConfig.port}/mcp`);
  });
}
