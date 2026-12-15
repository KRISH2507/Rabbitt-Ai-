import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createInventoryMcpServer } from './server';

async function main() {
  const server = createInventoryMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('Blackberrys Inventory MCP Server running on stdio');
}

main().catch((err) => {
  console.error('Fatal MCP stdio error:', err);
  process.exit(1);
});
