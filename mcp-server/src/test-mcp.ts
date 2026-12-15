import assert from 'node:assert/strict';
import http from 'node:http';
import { createInventoryMcpServer, mcpConfig } from './server';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { createApp } from '../../backend/src/index';

async function testMcp() {
  // Start backend ephemerally
  const app = createApp();
  const backendServer = http.createServer(app);
  await new Promise<void>((resolve) => backendServer.listen(0, resolve));
  const addr = backendServer.address() as { port: number };
  mcpConfig.backendUrl = `http://127.0.0.1:${addr.port}`;
  mcpConfig.agentKey = 'agt_inventory_ops';
  mcpConfig.agentSecret = 'operator-secret-2026';

  const mcpServer = createInventoryMcpServer();
  const client = new Client({ name: 'test-mcp-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  try {
    await Promise.all([
      mcpServer.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    const tools = await client.listTools();
    console.log('MCP tools discovered:', tools.tools.map((t) => t.name).join(', '));
    assert.ok(tools.tools.length >= 10);

    const whoami = await client.callTool({ name: 'agent_whoami', arguments: {} });
    assert.ok(!whoami.isError);
    const whoamiText = (whoami.content as Array<{ text: string }>)[0].text;
    assert.ok(whoamiText.includes('agt_inventory_ops'));

    const catalog = await client.callTool({
      name: 'list_catalog',
      arguments: { limit: 3 },
    });
    assert.ok(!catalog.isError);

    const adj = await client.callTool({
      name: 'adjust_stock',
      arguments: { sku: '8909520551264', delta: 3, reason: 'MCP integration test' },
    });
    assert.ok(!adj.isError);

    // Operator agent lacks catalog:delete -> must return isError=true with RBAC forbidden!
    const delBlocked = await client.callTool({
      name: 'delete_product',
      arguments: { idOrSku: '8909520551264' },
    });
    assert.equal(delBlocked.isError, true);
    const delText = (delBlocked.content as Array<{ text: string }>)[0].text;
    assert.ok(delText.includes('AGENT_RBAC_FORBIDDEN'));

    console.log('ALL MCP SERVER TOOL & RBAC TESTS PASSED!');
  } finally {
    await client.close();
    await mcpServer.close();
    backendServer.close();
  }
}

testMcp().catch((err) => {
  console.error('MCP test failure:', err);
  process.exit(1);
});
