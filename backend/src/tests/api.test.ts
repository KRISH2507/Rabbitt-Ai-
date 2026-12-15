import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createApp } from '../index';

async function runTests() {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  async function req(
    urlPath: string,
    options: { method?: string; token?: string; body?: unknown; formData?: FormData } = {}
  ) {
    const headers: Record<string, string> = {};
    if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
    let body: BodyInit | undefined;
    if (options.formData) {
      body = options.formData;
    } else if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: options.method || 'GET',
      headers,
      body,
    });
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(text);
    } catch {
      // binary response
    }
    return { status: res.status, json, headers: res.headers, rawLength: text.length };
  }

  try {
    console.log('1. Testing Health & Agent Manifest...');
    const health = await req('/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.status, 'ok');

    const manifest = await req('/agent/v1/manifest');
    assert.equal(manifest.status, 200);
    assert.equal(manifest.json.brand, 'Blackberrys');

    console.log('2. Testing Human Auth & RBAC...');
    const adminLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@blackberrys.local', password: 'Admin@123' },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = String(adminLogin.json.access_token);

    const analystLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'analyst@blackberrys.local', password: 'Analyst@123' },
    });
    assert.equal(analystLogin.status, 200);
    const analystToken = String(analystLogin.json.access_token);

    // Analyst blocked from creating product
    const analystBlocked = await req('/api/products', {
      method: 'POST',
      token: analystToken,
      body: { title: 'Blocked Shirt', category: 'Formal Shirts', sku: 'BB-BLK-1', price: 1999 },
    });
    assert.equal(analystBlocked.status, 403);

    console.log('3. Testing Excel Upload & Export...');
    const sampleXlsxPath = path.resolve(process.cwd(), '../sample-data/blackberrys-inventory-sample.xlsx');
    assert.ok(fs.existsSync(sampleXlsxPath), 'Sample xlsx must exist');
    const form = new FormData();
    form.append('file', new Blob([fs.readFileSync(sampleXlsxPath)]), 'sample.xlsx');
    const uploadRes = await req('/api/excel/upload', {
      method: 'POST',
      token: adminToken,
      formData: form,
    });
    assert.equal(uploadRes.status, 200);

    const exportRes = await req('/api/excel/export?type=inventory&format=csv', { token: analystToken });
    assert.equal(exportRes.status, 200);
    assert.ok(exportRes.rawLength > 200);

    console.log('4. Testing Prompt CRUD, Export Trigger & Prompt Dashboards...');
    const promptDash = await req('/api/prompts/execute', {
      method: 'POST',
      token: analystToken,
      body: { prompt: 'Build a dashboard showing revenue by category and low stock alerts' },
    });
    assert.equal(promptDash.status, 200);
    assert.ok((promptDash.json as { dashboard?: unknown }).dashboard);

    // Analyst blocked from Prompt Create
    const promptCreateBlocked = await req('/api/prompts/execute', {
      method: 'POST',
      token: analystToken,
      body: { prompt: 'Add product "Test Blazer" SKU BB-TEST-999 price 5999 stock 10' },
    });
    assert.equal(promptCreateBlocked.status, 403);

    // Admin Prompt Create -> Update -> Delete
    const promptCreateOk = await req('/api/prompts/execute', {
      method: 'POST',
      token: adminToken,
      body: { prompt: 'Add product "Blackberrys Test Silk Blazer" in Blazers SKU BB-TEST-999 price 9999 stock 20' },
    });
    assert.equal(promptCreateOk.status, 200);

    const promptUpdateOk = await req('/api/prompts/execute', {
      method: 'POST',
      token: adminToken,
      body: { prompt: 'Increase stock for SKU BB-TEST-999 by 15' },
    });
    assert.equal(promptUpdateOk.status, 200);

    const promptDeleteOk = await req('/api/prompts/execute', {
      method: 'POST',
      token: adminToken,
      body: { prompt: 'Delete SKU BB-TEST-999' },
    });
    assert.equal(promptDeleteOk.status, 200);

    console.log('5. Testing Agent Auth, JSON Serving & Agent RBAC...');
    // Human token rejected on Agent endpoint
    const humanOnAgent = await req('/agent/v1/catalog', { token: adminToken });
    assert.equal(humanOnAgent.status, 401);

    const readerLogin = await req('/agent/v1/auth/login', {
      method: 'POST',
      body: { agent_key: 'agt_catalog_reader', agent_secret: 'reader-secret-2026' },
    });
    assert.equal(readerLogin.status, 200);
    const readerToken = String(readerLogin.json.access_token);

    const agentCatalog = await req('/agent/v1/catalog?limit=5', { token: readerToken });
    assert.equal(agentCatalog.status, 200);
    assert.equal(agentCatalog.json.schema_version, '1.0');

    // Reader blocked from adjusting inventory
    const readerAdjustBlocked = await req('/agent/v1/inventory/adjust', {
      method: 'POST',
      token: readerToken,
      body: { sku: '8909520551264', delta: 5 },
    });
    assert.equal(readerAdjustBlocked.status, 403);

    // Operator allowed to adjust inventory, blocked from deleting
    const opsLogin = await req('/agent/v1/auth/login', {
      method: 'POST',
      body: { agent_key: 'agt_inventory_ops', agent_secret: 'operator-secret-2026' },
    });
    assert.equal(opsLogin.status, 200);
    const opsToken = String(opsLogin.json.access_token);

    const opsAdjust = await req('/agent/v1/inventory/adjust', {
      method: 'POST',
      token: opsToken,
      body: { sku: '8909520551264', delta: 2, reason: 'Automated test' },
    });
    assert.equal(opsAdjust.status, 200);

    const opsDeleteBlocked = await req('/agent/v1/products/8909520551264', {
      method: 'DELETE',
      token: opsToken,
    });
    assert.equal(opsDeleteBlocked.status, 403);

    console.log('ALL BACKEND TESTS PASSED!');
  } finally {
    server.close();
  }
}

runTests().catch((err) => {
  console.error('Test failure:', err);
  process.exit(1);
});
