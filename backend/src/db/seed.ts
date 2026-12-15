import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import * as XLSX from 'xlsx';
import { getDb } from './client';
import { AGENT_ROLE_SCOPES, AgentRole, HumanRole } from '../middleware/auth';

interface RawProduct {
  external_id: string;
  handle: string;
  title: string;
  product_type: string;
  vendor: string;
  tags: string[];
  image_url: string;
  body_html: string;
  variants: Array<{
    sku: string;
    title: string;
    price: number;
  }>;
}

const CATEGORY_MAP: Record<string, string> = {
  'Formal Shirts': 'Formal Shirts',
  'men-trousers': 'Trousers',
  'Three Piece Suits': 'Suits',
  'Two Piece Suits': 'Suits',
  Blazers: 'Blazers',
  khakis: 'Khakis & Chinos',
  'FOOTWEAR AND ACCESSORIES': 'Footwear & Accessories',
};

const WAREHOUSES = ['Gurugram-HQ', 'Mumbai-West', 'Bengaluru-South'];
const CHANNELS: Array<'D2C Web' | 'Marketplace' | 'Retail POS'> = [
  'D2C Web',
  'Marketplace',
  'Retail POS',
];
const REGIONS = ['North India', 'West India', 'South India', 'East India'];

function deterministicNumber(seed: number, min: number, max: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  const frac = x - Math.floor(x);
  return Math.floor(min + frac * (max - min + 1));
}

export function runSeed(forceReset = true): void {
  const db = getDb();

  if (!forceReset) {
    const existing = db.get<{ count: number }>('SELECT COUNT(*) as count FROM products');
    if (existing && existing.count > 0) {
      return;
    }
  }

  console.log('Seeding Blackberrys Admin & Inventory database...');

  db.transaction(() => {
    if (forceReset) {
      db.exec(`
        DELETE FROM audit_logs;
        DELETE FROM saved_dashboards;
        DELETE FROM sales_orders;
        DELETE FROM variants;
        DELETE FROM products;
        DELETE FROM agents;
        DELETE FROM users;
      `);
    }

    // 1. Seed Human Users (RBAC)
    const users: Array<{ email: string; name: string; password: string; role: HumanRole }> = [
      {
        email: 'admin@blackberrys.local',
        name: 'Aarav Mehta (VP Ops)',
        password: 'Admin@123',
        role: 'admin',
      },
      {
        email: 'manager@blackberrys.local',
        name: 'Priya Sharma (Inventory Mgr)',
        password: 'Manager@123',
        role: 'inventory_manager',
      },
      {
        email: 'analyst@blackberrys.local',
        name: 'Rohan Verma (Merch Analyst)',
        password: 'Analyst@123',
        role: 'analyst',
      },
    ];

    for (const u of users) {
      const hash = bcrypt.hashSync(u.password, 10);
      db.run(
        `INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)`,
        u.email,
        u.name,
        hash,
        u.role
      );
    }

    // 2. Seed AI Agents (Agent Auth & RBAC)
    const agents: Array<{
      name: string;
      agentKey: string;
      secret: string;
      role: AgentRole;
      description: string;
    }> = [
      {
        name: 'Catalog Reader Agent',
        agentKey: 'agt_catalog_reader',
        secret: 'reader-secret-2026',
        role: 'agent_reader',
        description: 'Read-only AI agent for merchandising insights, catalog discovery, and stock checks.',
      },
      {
        name: 'Inventory Operator Agent',
        agentKey: 'agt_inventory_ops',
        secret: 'operator-secret-2026',
        role: 'agent_operator',
        description: 'Replenishment and catalog maintenance agent; can create/update SKUs and adjust stock, cannot delete.',
      },
      {
        name: 'Super Admin Agent',
        agentKey: 'agt_super_admin',
        secret: 'superadmin-secret-2026',
        role: 'agent_admin',
        description: 'Full-access automation agent including destructive product lifecycle operations.',
      },
    ];

    for (const a of agents) {
      const hash = bcrypt.hashSync(a.secret, 10);
      db.run(
        `INSERT INTO agents (name, agent_key, secret_hash, role, scopes, description)
         VALUES (?, ?, ?, ?, ?, ?)`,
        a.name,
        a.agentKey,
        hash,
        a.role,
        JSON.stringify(AGENT_ROLE_SCOPES[a.role]),
        a.description
      );
    }

    // 3. Seed Real Blackberrys Products + Variants
    const rawCandidates = [
      path.resolve(__dirname, 'blackberrys-raw.json'),
      path.resolve(process.cwd(), 'src/db/blackberrys-raw.json'),
      path.resolve(process.cwd(), 'backend/dist/db/blackberrys-raw.json'),
      path.resolve(process.cwd(), 'backend/src/db/blackberrys-raw.json'),
    ];
    const rawPath = rawCandidates.find((p) => fs.existsSync(p));
    if (!rawPath) {
      throw new Error(`blackberrys-raw.json not found in: ${rawCandidates.join(', ')}`);
    }
    const rawProducts = JSON.parse(fs.readFileSync(rawPath, 'utf-8')) as RawProduct[];

    const insertedVariants: Array<{
      productId: number;
      variantId: number;
      sku: string;
      title: string;
      category: string;
      price: number;
    }> = [];

    let seedCounter = 1;
    for (const p of rawProducts) {
      const category = CATEGORY_MAP[p.product_type] || p.product_type || 'Menswear';
      const prodRes = db.run(
        `INSERT INTO products (external_id, handle, title, brand, category, description, status, image_url, tags)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        p.external_id,
        p.handle,
        p.title,
        p.vendor || 'Blackberrys',
        category,
        p.body_html || `${p.title} from Blackberrys D2C collection.`,
        'active',
        p.image_url || '',
        JSON.stringify(p.tags || [])
      );
      const productId = Number(prodRes.lastInsertRowid);

      const variants = p.variants?.length
        ? p.variants.slice(0, 3)
        : [{ sku: `BB-${p.external_id}-STD`, title: 'Standard', price: 2999 }];

      const usedSkus = new Set<string>();
      for (let idx = 0; idx < variants.length; idx++) {
        const v = variants[idx];
        seedCounter++;
        let sku = (v.sku || `BB-${productId}-${idx + 1}`).trim();
        if (usedSkus.has(sku)) {
          sku = `${sku}-${idx + 1}`;
        }
        usedSkus.add(sku);

        const price = Number(v.price) > 0 ? Number(v.price) : 2999;
        const costPrice = Math.round(price * (0.48 + (seedCounter % 12) * 0.01));
        const reorderPoint = 15 + (seedCounter % 4) * 5; // 15, 20, 25, 30
        // ~18% of variants intentionally low stock for realistic alerts
        const isLow = seedCounter % 6 === 0;
        const stockQty = isLow
          ? deterministicNumber(seedCounter, 2, reorderPoint - 2)
          : deterministicNumber(seedCounter, reorderPoint + 8, 130);
        const reservedQty = deterministicNumber(seedCounter + 11, 0, Math.min(6, stockQty));
        const warehouse = WAREHOUSES[seedCounter % WAREHOUSES.length];

        try {
          const varRes = db.run(
            `INSERT INTO variants (product_id, sku, title, price, cost_price, stock_qty, reserved_qty, reorder_point, warehouse)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            productId,
            sku,
            v.title || 'Standard',
            price,
            costPrice,
            stockQty,
            reservedQty,
            reorderPoint,
            warehouse
          );
          insertedVariants.push({
            productId,
            variantId: Number(varRes.lastInsertRowid),
            sku,
            title: p.title,
            category,
            price,
          });
        } catch {
          // If duplicate SKU across raw products, disambiguate cleanly
          const uniqueSku = `${sku}-${productId}`;
          const varRes = db.run(
            `INSERT INTO variants (product_id, sku, title, price, cost_price, stock_qty, reserved_qty, reorder_point, warehouse)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            productId,
            uniqueSku,
            v.title || 'Standard',
            price,
            costPrice,
            stockQty,
            reservedQty,
            reorderPoint,
            warehouse
          );
          insertedVariants.push({
            productId,
            variantId: Number(varRes.lastInsertRowid),
            sku: uniqueSku,
            title: p.title,
            category,
            price,
          });
        }
      }
    }

    // 4. Seed 150 realistic Sales Orders across last 60 days
    const now = new Date();
    for (let i = 1; i <= 150; i++) {
      const v = insertedVariants[(i * 7) % insertedVariants.length];
      const daysAgo = deterministicNumber(i + 30, 0, 59);
      const d = new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000);
      const orderDate = d.toISOString().slice(0, 10);
      const qty = deterministicNumber(i + 77, 1, 5);
      const channel = CHANNELS[i % CHANNELS.length];
      const region = REGIONS[i % REGIONS.length];
      const status = i % 25 === 0 ? 'processing' : 'fulfilled';
      const orderNumber = `BB-ORD-${String(2026000 + i)}`;

      db.run(
        `INSERT INTO sales_orders
         (order_number, product_id, variant_id, sku, product_title, category, quantity, unit_price, total_amount, channel, region, order_date, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        orderNumber,
        v.productId,
        v.variantId,
        v.sku,
        v.title,
        v.category,
        qty,
        v.price,
        Number((qty * v.price).toFixed(2)),
        channel,
        region,
        orderDate,
        status
      );
    }

    // 5. Seed initial Saved Dashboards
    const defaultDashboards = [
      {
        title: 'Executive Revenue & Category Pulse',
        prompt: 'Show revenue by category, channel split, and low stock alerts',
        spec: {
          title: 'Executive Revenue & Category Pulse',
          subtitle: 'Live Blackberrys D2C inventory & revenue breakdown',
          metrics: ['revenue', 'category', 'channel', 'low_stock'],
          chartTypes: ['bar', 'pie'],
        },
      },
      {
        title: 'Warehouse Stock & Margin Health',
        prompt: 'Build a dashboard of stock valuation by warehouse and top selling SKUs',
        spec: {
          title: 'Warehouse Stock & Margin Health',
          subtitle: 'Distribution across Gurugram, Mumbai, and Bengaluru hubs',
          metrics: ['warehouse', 'top_skus', 'margin'],
          chartTypes: ['bar', 'line'],
        },
      },
    ];

    for (const d of defaultDashboards) {
      db.run(
        `INSERT INTO saved_dashboards (title, prompt, spec_json, created_by) VALUES (?, ?, ?, ?)`,
        d.title,
        d.prompt,
        JSON.stringify(d.spec),
        'admin@blackberrys.local'
      );
    }

    // 6. Seed initial Audit Logs
    db.run(
      `INSERT INTO audit_logs (actor_type, actor_id, actor_role, action, resource, details_json, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      'human',
      'admin@blackberrys.local',
      'admin',
      'seed:catalog',
      '/db/seed',
      JSON.stringify({ products: rawProducts.length, variants: insertedVariants.length, orders: 150 }),
      'allowed'
    );
  });

  if (require.main === module) {
    generateSampleDataFiles();
  }
  console.log('Seed completed successfully.');
}

export function generateSampleDataFiles(): void {
  const sampleDir = path.resolve(process.cwd(), '../sample-data');
  if (!fs.existsSync(sampleDir)) {
    fs.mkdirSync(sampleDir, { recursive: true });
  }

  const sampleInventoryRows = [
    {
      sku: 'BB-SAMPLE-SHIRT-01',
      title: 'Blackberrys TechPro Stretch Shirt - Royal Navy',
      category: 'Formal Shirts',
      variant_title: '40 / Slim Fit',
      price: 2999,
      cost_price: 1450,
      stock_qty: 65,
      reorder_point: 20,
      warehouse: 'Gurugram-HQ',
      status: 'active',
    },
    {
      sku: 'BB-SAMPLE-BLAZER-02',
      title: 'Blackberrys Casuale Linen Blazer - Sand',
      category: 'Blazers',
      variant_title: '42 / Regular',
      price: 8999,
      cost_price: 4400,
      stock_qty: 12,
      reorder_point: 15,
      warehouse: 'Mumbai-West',
      status: 'active',
    },
    {
      sku: 'BB-SAMPLE-TROUSER-03',
      title: 'Blackberrys Urban Slim Trouser - Charcoal',
      category: 'Trousers',
      variant_title: '32 / Slim',
      price: 3499,
      cost_price: 1680,
      stock_qty: 48,
      reorder_point: 18,
      warehouse: 'Bengaluru-South',
      status: 'active',
    },
    {
      sku: 'BB-SAMPLE-SUIT-04',
      title: 'Blackberrys Bandhgala Heritage Suit - Midnight',
      category: 'Suits',
      variant_title: '40 / Tailored',
      price: 14999,
      cost_price: 7600,
      stock_qty: 9,
      reorder_point: 10,
      warehouse: 'Gurugram-HQ',
      status: 'active',
    },
    {
      sku: 'BB-SAMPLE-SHOE-05',
      title: 'Blackberrys Handcrafted Oxford Brogue - Tan',
      category: 'Footwear & Accessories',
      variant_title: 'UK 9',
      price: 5999,
      cost_price: 2950,
      stock_qty: 34,
      reorder_point: 12,
      warehouse: 'Mumbai-West',
      status: 'active',
    },
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleInventoryRows);
  XLSX.utils.book_append_sheet(wb, ws, 'Inventory');
  XLSX.writeFile(wb, path.join(sampleDir, 'blackberrys-inventory-sample.xlsx'));

  const csvContent = XLSX.utils.sheet_to_csv(ws);
  fs.writeFileSync(path.join(sampleDir, 'blackberrys-inventory-sample.csv'), csvContent, 'utf-8');
}

if (require.main === module) {
  runSeed(true);
}
