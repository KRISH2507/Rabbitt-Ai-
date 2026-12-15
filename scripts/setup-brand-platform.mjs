#!/usr/bin/env node
/**
 * Automated Setup Workflow: Brand URL + Excel Upload -> Base E-Commerce Site (Shopify) + Agentic JSON Site
 *
 * Usage:
 *   node scripts/setup-brand-platform.mjs \
 *     --brand-name "Blackberrys" \
 *     --brand-url "https://blackberrys.com" \
 *     --excel "sample-data/blackberrys-inventory-sample.xlsx" \
 *     --api-base "http://localhost:4000"
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const XLSX = require(path.resolve(process.cwd(), 'backend/node_modules/xlsx'));

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
      args[key] = val;
    }
  }
  return args;
}

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function escapeCsv(val) {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

async function fetchBrandProducts(brandUrl) {
  const cleanUrl = brandUrl.replace(/\/$/, '');
  const endpoint = `${cleanUrl}/products.json?limit=30`;
  console.log(`[1/4] Fetching live product catalog from ${endpoint}...`);
  try {
    const res = await fetch(endpoint, { headers: { 'User-Agent': 'Blackberrys-AdminOS-Setup/1.0' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const list = Array.isArray(data.products) ? data.products : [];
    console.log(`      Fetched ${list.length} products from ${cleanUrl}`);
    return list.map((p) => ({
      handle: p.handle || slugify(p.title),
      title: p.title,
      vendor: p.vendor || 'Brand',
      category: p.product_type || 'Apparel',
      description: (p.body_html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
      tags: Array.isArray(p.tags) ? p.tags : [],
      image_url: p.images?.[0]?.src || '',
      variants: (p.variants || []).slice(0, 3).map((v, idx) => ({
        sku: v.sku || `${slugify(p.handle).toUpperCase()}-${idx + 1}`,
        variant_title: v.title || 'Default',
        price: Number(v.price || 1999),
        stock_qty: 40,
        reorder_point: 15,
        warehouse: 'Gurugram-HQ',
      })),
    }));
  } catch (err) {
    console.warn(`      Live fetch warning (${err.message}). Using local Blackberrys fallback catalog.`);
    const fallbackPath = path.resolve(process.cwd(), 'backend/src/db/blackberrys-raw.json');
    if (fs.existsSync(fallbackPath)) {
      const raw = JSON.parse(fs.readFileSync(fallbackPath, 'utf-8'));
      return raw.slice(0, 20).map((p) => ({
        handle: p.handle,
        title: p.title,
        vendor: p.vendor || 'Blackberrys',
        category: p.product_type || 'Menswear',
        description: p.body_html || '',
        tags: p.tags || [],
        image_url: p.image_url || '',
        variants: p.variants.map((v) => ({
          sku: v.sku,
          variant_title: v.title || 'Default',
          price: Number(v.price || 2499),
          stock_qty: 40,
          reorder_point: 15,
          warehouse: 'Gurugram-HQ',
        })),
      }));
    }
    return [];
  }
}

function mergeExcelInventory(catalog, excelPath) {
  if (!excelPath || !fs.existsSync(excelPath)) {
    console.log('[2/4] No Excel file supplied or found; skipping Excel merge.');
    return catalog;
  }
  console.log(`[2/4] Parsing Excel/CSV upload from ${excelPath}...`);
  const wb = XLSX.readFile(excelPath);
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
  console.log(`      Merged ${rows.length} inventory rows from spreadsheet.`);

  const skuIndex = new Map();
  for (const prod of catalog) {
    for (const v of prod.variants) {
      skuIndex.set(String(v.sku).toLowerCase(), { prod, v });
    }
  }

  for (const r of rows) {
    const sku = String(r.sku || r.SKU || '').trim();
    if (!sku) continue;
    const hit = skuIndex.get(sku.toLowerCase());
    if (hit) {
      if (r.price) hit.v.price = Number(r.price);
      if (r.stock_qty !== '') hit.v.stock_qty = Number(r.stock_qty);
      if (r.reorder_point !== '') hit.v.reorder_point = Number(r.reorder_point);
      if (r.warehouse) hit.v.warehouse = String(r.warehouse);
    } else {
      const title = String(r.title || r.product_title || sku);
      catalog.push({
        handle: slugify(title),
        title,
        vendor: String(r.brand || 'Brand'),
        category: String(r.category || 'Apparel'),
        description: `${title} imported from ${path.basename(excelPath)}`,
        tags: [String(r.category || 'Apparel')],
        image_url: '',
        variants: [
          {
            sku,
            variant_title: String(r.variant_title || 'Default'),
            price: Number(r.price || 1999),
            stock_qty: Number(r.stock_qty || 25),
            reorder_point: Number(r.reorder_point || 15),
            warehouse: String(r.warehouse || 'Gurugram-HQ'),
          },
        ],
      });
    }
  }
  return catalog;
}

function generateShopifyArtifacts(outDir, brandName, brandUrl, catalog) {
  console.log('[3/4] Generating Base E-Commerce Site (Shopify CSV + Store Config)...');
  const headers = [
    'Handle',
    'Title',
    'Body (HTML)',
    'Vendor',
    'Type',
    'Tags',
    'Published',
    'Option1 Name',
    'Option1 Value',
    'Variant SKU',
    'Variant Inventory Qty',
    'Variant Price',
    'Image Src',
    'Status',
  ];

  const csvLines = [headers.join(',')];
  for (const p of catalog) {
    p.variants.forEach((v, idx) => {
      const row = [
        p.handle,
        idx === 0 ? p.title : '',
        idx === 0 ? `<p>${p.description}</p>` : '',
        idx === 0 ? brandName : '',
        idx === 0 ? p.category : '',
        idx === 0 ? (p.tags || []).join(', ') : '',
        idx === 0 ? 'TRUE' : '',
        'Size/Variant',
        v.variant_title,
        v.sku,
        v.stock_qty,
        v.price,
        idx === 0 ? p.image_url : '',
        'active',
      ];
      csvLines.push(row.map(escapeCsv).join(','));
    });
  }

  fs.writeFileSync(path.join(outDir, 'shopify-products-import.csv'), csvLines.join('\n'), 'utf-8');

  const baseSiteConfig = {
    brand_name: brandName,
    source_url: brandUrl,
    shopify_ready: true,
    shopify_store_domain: process.env.SHOPIFY_STORE_DOMAIN || `${slugify(brandName)}.myshopify.com`,
    admin_only_mode: true,
    total_products: catalog.length,
    total_skus: catalog.reduce((sum, p) => sum + p.variants.length, 0),
    rbac_roles: ['admin', 'inventory_manager', 'analyst'],
    generated_at: new Date().toISOString(),
  };
  fs.writeFileSync(
    path.join(outDir, 'base-site-config.json'),
    JSON.stringify(baseSiteConfig, null, 2),
    'utf-8'
  );
}

function generateAgenticArtifacts(outDir, brandName, brandUrl, apiBase, catalog) {
  console.log('[4/4] Generating Agentic JSON Site & MCP Client Configuration...');
  const cleanApi = apiBase.replace(/\/$/, '');

  const manifest = {
    schema_version: '1.0',
    brand: brandName,
    brand_url: brandUrl,
    agentic_base_url: `${cleanApi}/agent/v1`,
    auth: {
      login_endpoint: `${cleanApi}/agent/v1/auth/login`,
      type: 'bearer_jwt',
      roles: ['agent_reader', 'agent_operator', 'agent_admin'],
    },
    endpoints: {
      catalog: `${cleanApi}/agent/v1/catalog`,
      inventory: `${cleanApi}/agent/v1/inventory`,
      low_stock: `${cleanApi}/agent/v1/inventory/low-stock`,
      sales: `${cleanApi}/agent/v1/sales`,
      analytics: `${cleanApi}/agent/v1/analytics/summary`,
      adjust_stock: `${cleanApi}/agent/v1/inventory/adjust`,
    },
  };

  const agentCatalog = {
    schema_version: '1.0',
    brand: brandName,
    generated_at: new Date().toISOString(),
    count: catalog.length,
    data: catalog,
  };

  const flatInventory = catalog.flatMap((p) =>
    p.variants.map((v) => ({
      sku: v.sku,
      title: p.title,
      category: p.category,
      variant_title: v.variant_title,
      price: v.price,
      stock_qty: v.stock_qty,
      reorder_point: v.reorder_point,
      is_low_stock: v.stock_qty <= v.reorder_point,
      warehouse: v.warehouse,
    }))
  );

  const agentInventory = {
    schema_version: '1.0',
    brand: brandName,
    generated_at: new Date().toISOString(),
    count: flatInventory.length,
    data: flatInventory,
  };

  const mcpConfig = {
    mcpServers: {
      [`${slugify(brandName)}-inventory`]: {
        command: 'npx',
        args: ['tsx', 'mcp-server/src/stdio.ts'],
        env: {
          BACKEND_URL: cleanApi,
          AGENT_KEY: 'agt_inventory_ops',
          AGENT_SECRET: 'operator-secret-2026',
        },
      },
    },
  };

  fs.writeFileSync(path.join(outDir, 'agent-manifest.json'), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(path.join(outDir, 'agent-catalog.json'), JSON.stringify(agentCatalog, null, 2));
  fs.writeFileSync(path.join(outDir, 'agent-inventory.json'), JSON.stringify(agentInventory, null, 2));
  fs.writeFileSync(path.join(outDir, 'mcp-client-config.json'), JSON.stringify(mcpConfig, null, 2));
}

async function main() {
  const args = parseArgs(process.argv);
  const brandName = args['brand-name'] || 'Blackberrys';
  const brandUrl = args['brand-url'] || 'https://blackberrys.com';
  const excelPath = args['excel'] || 'sample-data/blackberrys-inventory-sample.xlsx';
  const apiBase = args['api-base'] || 'http://localhost:4000';

  const outDir = path.resolve(process.cwd(), 'generated', slugify(brandName));
  fs.mkdirSync(outDir, { recursive: true });

  let catalog = await fetchBrandProducts(brandUrl);
  catalog = mergeExcelInventory(catalog, path.resolve(process.cwd(), excelPath));
  generateShopifyArtifacts(outDir, brandName, brandUrl, catalog);
  generateAgenticArtifacts(outDir, brandName, brandUrl, apiBase, catalog);

  console.log(`\nDone! Generated Base Site & Agentic JSON artifacts in: ${outDir}`);
}

main().catch((err) => {
  console.error('Setup workflow failed:', err);
  process.exit(1);
});
