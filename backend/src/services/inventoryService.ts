import { getDb } from '../db/client';

export interface InventoryRow {
  variant_id: number;
  product_id: number;
  handle: string;
  title: string;
  brand: string;
  category: string;
  description: string;
  status: string;
  image_url: string;
  sku: string;
  variant_title: string;
  price: number;
  cost_price: number;
  stock_qty: number;
  reserved_qty: number;
  available_qty: number;
  reorder_point: number;
  warehouse: string;
  is_low_stock: boolean;
  margin_pct: number;
  updated_at: string;
}

export interface ProductRow {
  id: number;
  external_id: string | null;
  handle: string;
  title: string;
  brand: string;
  category: string;
  description: string;
  status: string;
  image_url: string;
  tags: string;
  created_at: string;
  updated_at: string;
}

export interface ProductFilter {
  search?: string;
  category?: string;
  status?: string;
  warehouse?: string;
  lowStockOnly?: boolean;
  limit?: number;
  offset?: number;
}

export interface CreateProductInput {
  title: string;
  category: string;
  brand?: string;
  description?: string;
  status?: 'active' | 'draft' | 'archived';
  sku: string;
  variantTitle?: string;
  price: number;
  costPrice?: number;
  stockQty?: number;
  reorderPoint?: number;
  warehouse?: string;
  imageUrl?: string;
}

export interface UpdateProductInput {
  title?: string;
  category?: string;
  description?: string;
  status?: 'active' | 'draft' | 'archived';
  price?: number;
  costPrice?: number;
  stockQty?: number;
  reorderPoint?: number;
  warehouse?: string;
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
}

export function listInventoryItems(filter: ProductFilter = {}) {
  const db = getDb();
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filter.search) {
    const q = `%${filter.search.trim()}%`;
    conditions.push('(p.title LIKE ? OR v.sku LIKE ? OR p.category LIKE ? OR v.warehouse LIKE ?)');
    params.push(q, q, q, q);
  }
  if (filter.category && filter.category !== 'all') {
    conditions.push('LOWER(p.category) = LOWER(?)');
    params.push(filter.category);
  }
  if (filter.status && filter.status !== 'all') {
    conditions.push('p.status = ?');
    params.push(filter.status);
  }
  if (filter.warehouse && filter.warehouse !== 'all') {
    conditions.push('v.warehouse = ?');
    params.push(filter.warehouse);
  }
  if (filter.lowStockOnly) {
    conditions.push('v.stock_qty <= v.reorder_point');
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(Number(filter.limit || 200), 500);
  const offset = Number(filter.offset || 0);

  const rows = db.all<Omit<InventoryRow, 'is_low_stock'> & { is_low_stock: number }>(
    `SELECT
       v.id as variant_id,
       p.id as product_id,
       p.handle,
       p.title,
       p.brand,
       p.category,
       p.description,
       p.status,
       p.image_url,
       v.sku,
       v.title as variant_title,
       v.price,
       v.cost_price,
       v.stock_qty,
       v.reserved_qty,
       (v.stock_qty - v.reserved_qty) as available_qty,
       v.reorder_point,
       v.warehouse,
       CASE WHEN v.stock_qty <= v.reorder_point THEN 1 ELSE 0 END as is_low_stock,
       ROUND((v.price - v.cost_price) * 100.0 / NULLIF(v.price, 0), 1) as margin_pct,
       v.updated_at
     FROM variants v
     JOIN products p ON p.id = v.product_id
     ${whereClause}
     ORDER BY p.id DESC, v.id ASC
     LIMIT ? OFFSET ?`,
    ...params,
    limit,
    offset
  );

  const countRow = db.get<{ total: number }>(
    `SELECT COUNT(*) as total
     FROM variants v
     JOIN products p ON p.id = v.product_id
     ${whereClause}`,
    ...params
  );

  return {
    items: rows.map((r) => ({
      ...r,
      is_low_stock: Boolean(r.is_low_stock),
    })),
    total: countRow?.total || 0,
  };
}

export function listGroupedCatalog(filter: ProductFilter = {}) {
  const db = getDb();
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filter.search) {
    const q = `%${filter.search.trim()}%`;
    conditions.push('(p.title LIKE ? OR p.category LIKE ? OR p.handle LIKE ?)');
    params.push(q, q, q);
  }
  if (filter.category && filter.category !== 'all') {
    conditions.push('LOWER(p.category) = LOWER(?)');
    params.push(filter.category);
  }
  if (filter.status && filter.status !== 'all') {
    conditions.push('p.status = ?');
    params.push(filter.status);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(Number(filter.limit || 100), 300);
  const offset = Number(filter.offset || 0);

  const products = db.all<ProductRow>(
    `SELECT * FROM products p ${whereClause} ORDER BY p.id DESC LIMIT ? OFFSET ?`,
    ...params,
    limit,
    offset
  );

  const totalRow = db.get<{ total: number }>(
    `SELECT COUNT(*) as total FROM products p ${whereClause}`,
    ...params
  );

  const enriched = products.map((p) => {
    const variants = db.all<Record<string, unknown>>(
      `SELECT * FROM variants WHERE product_id = ? ORDER BY id ASC`,
      p.id as number
    );
    return {
      ...p,
      tags: JSON.parse(String(p.tags || '[]')),
      variants,
    };
  });

  return {
    products: enriched,
    total: totalRow?.total || 0,
  };
}

export function getProductByIdOrSku(identifier: string | number) {
  const db = getDb();
  let product = db.get<ProductRow>(
    `SELECT * FROM products WHERE id = ?`,
    Number(identifier) || -1
  );
  if (!product) {
    const variant = db.get<{ product_id: number }>(
      `SELECT product_id FROM variants WHERE LOWER(sku) = LOWER(?)`,
      String(identifier)
    );
    if (variant) {
      product = db.get<ProductRow>(
        `SELECT * FROM products WHERE id = ?`,
        variant.product_id
      );
    }
  }
  if (!product) return null;

  const variants = db.all<Record<string, unknown>>(
    `SELECT * FROM variants WHERE product_id = ? ORDER BY id ASC`,
    product.id as number
  );
  const salesSummary = db.get<{ units_sold: number; revenue: number }>(
    `SELECT COALESCE(SUM(quantity), 0) as units_sold, COALESCE(SUM(total_amount), 0) as revenue
     FROM sales_orders WHERE product_id = ? AND status != 'cancelled'`,
    product.id as number
  );

  return {
    ...product,
    tags: JSON.parse(String(product.tags || '[]')),
    variants,
    sales_summary: salesSummary || { units_sold: 0, revenue: 0 },
  };
}

export function createProductWithVariant(input: CreateProductInput) {
  const db = getDb();
  const baseHandle = slugify(input.title) || `product-${Date.now()}`;
  const existingHandle = db.get<{ id: number }>(
    `SELECT id FROM products WHERE handle = ?`,
    baseHandle
  );
  const handle = existingHandle ? `${baseHandle}-${Date.now().toString().slice(-4)}` : baseHandle;

  const existingSku = db.get<{ id: number }>(
    `SELECT id FROM variants WHERE LOWER(sku) = LOWER(?)`,
    input.sku
  );
  if (existingSku) {
    throw new Error(`SKU '${input.sku}' already exists`);
  }

  return db.transaction(() => {
    const res = db.run(
      `INSERT INTO products (handle, title, brand, category, description, status, image_url, tags)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      handle,
      input.title,
      input.brand || 'Blackberrys',
      input.category,
      input.description || `${input.title} added via AdminOS.`,
      input.status || 'active',
      input.imageUrl || '',
      JSON.stringify([input.category])
    );
    const productId = Number(res.lastInsertRowid);
    const costPrice =
      input.costPrice !== undefined ? input.costPrice : Math.round(input.price * 0.52);

    db.run(
      `INSERT INTO variants (product_id, sku, title, price, cost_price, stock_qty, reserved_qty, reorder_point, warehouse)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      productId,
      input.sku.trim(),
      input.variantTitle || 'Default',
      input.price,
      costPrice,
      input.stockQty ?? 25,
      input.reorderPoint ?? 15,
      input.warehouse || 'Gurugram-HQ'
    );

    return getProductByIdOrSku(productId);
  });
}

export function updateProductOrVariant(identifier: string | number, updates: UpdateProductInput) {
  const db = getDb();
  const existing = getProductByIdOrSku(identifier);
  if (!existing) return null;

  const productId = Number(existing.id);

  db.transaction(() => {
    if (
      updates.title !== undefined ||
      updates.category !== undefined ||
      updates.description !== undefined ||
      updates.status !== undefined
    ) {
      db.run(
        `UPDATE products
         SET title = COALESCE(?, title),
             category = COALESCE(?, category),
             description = COALESCE(?, description),
             status = COALESCE(?, status),
             updated_at = datetime('now')
         WHERE id = ?`,
        updates.title ?? null,
        updates.category ?? null,
        updates.description ?? null,
        updates.status ?? null,
        productId
      );
    }

    if (
      updates.price !== undefined ||
      updates.costPrice !== undefined ||
      updates.stockQty !== undefined ||
      updates.reorderPoint !== undefined ||
      updates.warehouse !== undefined
    ) {
      // If identifier matched a specific SKU, update that SKU; otherwise update all variants of product
      const bySku = db.get<{ id: number }>(
        `SELECT id FROM variants WHERE LOWER(sku) = LOWER(?)`,
        String(identifier)
      );
      const targetClause = bySku ? 'id = ?' : 'product_id = ?';
      const targetVal = bySku ? bySku.id : productId;

      db.run(
        `UPDATE variants
         SET price = COALESCE(?, price),
             cost_price = COALESCE(?, cost_price),
             stock_qty = COALESCE(?, stock_qty),
             reorder_point = COALESCE(?, reorder_point),
             warehouse = COALESCE(?, warehouse),
             updated_at = datetime('now')
         WHERE ${targetClause}`,
        updates.price ?? null,
        updates.costPrice ?? null,
        updates.stockQty ?? null,
        updates.reorderPoint ?? null,
        updates.warehouse ?? null,
        targetVal
      );
    }
  });

  return getProductByIdOrSku(productId);
}

export function deleteProduct(identifier: string | number): { deleted: boolean; title?: string; id?: number } {
  const db = getDb();
  const existing = getProductByIdOrSku(identifier);
  if (!existing) return { deleted: false };

  db.run(`DELETE FROM products WHERE id = ?`, Number(existing.id));
  return { deleted: true, title: String(existing.title), id: Number(existing.id) };
}

export function adjustVariantStock(params: {
  skuOrVariantId: string | number;
  delta?: number;
  absoluteQty?: number;
  reason?: string;
}) {
  const db = getDb();
  const variant = db.get<{
    id: number;
    product_id: number;
    sku: string;
    stock_qty: number;
    reorder_point: number;
    warehouse: string;
  }>(
    `SELECT id, product_id, sku, stock_qty, reorder_point, warehouse
     FROM variants WHERE id = ? OR LOWER(sku) = LOWER(?)`,
    Number(params.skuOrVariantId) || -1,
    String(params.skuOrVariantId)
  );

  if (!variant) return null;

  const newQty =
    params.absoluteQty !== undefined
      ? Math.max(0, Math.round(params.absoluteQty))
      : Math.max(0, variant.stock_qty + Math.round(params.delta || 0));

  db.run(
    `UPDATE variants SET stock_qty = ?, updated_at = datetime('now') WHERE id = ?`,
    newQty,
    variant.id
  );

  return {
    variant_id: variant.id,
    product_id: variant.product_id,
    sku: variant.sku,
    previous_qty: variant.stock_qty,
    new_qty: newQty,
    reorder_point: variant.reorder_point,
    is_low_stock: newQty <= variant.reorder_point,
    warehouse: variant.warehouse,
    reason: params.reason || 'Manual adjustment',
  };
}

export function listSalesOrders(filter: {
  channel?: string;
  category?: string;
  search?: string;
  limit?: number;
} = {}) {
  const db = getDb();
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filter.channel && filter.channel !== 'all') {
    conditions.push('channel = ?');
    params.push(filter.channel);
  }
  if (filter.category && filter.category !== 'all') {
    conditions.push('LOWER(category) = LOWER(?)');
    params.push(filter.category);
  }
  if (filter.search) {
    const q = `%${filter.search.trim()}%`;
    conditions.push('(order_number LIKE ? OR sku LIKE ? OR product_title LIKE ?)');
    params.push(q, q, q);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(Number(filter.limit || 150), 500);

  return db.all<Record<string, unknown>>(
    `SELECT * FROM sales_orders ${whereClause} ORDER BY order_date DESC, id DESC LIMIT ?`,
    ...params,
    limit
  );
}

export function getAnalyticsOverview() {
  const db = getDb();

  const invSummary = db.get<{
    total_products: number;
    total_skus: number;
    total_units: number;
    inventory_retail_value: number;
    inventory_cost_value: number;
    low_stock_count: number;
  }>(`
    SELECT
      (SELECT COUNT(*) FROM products WHERE status = 'active') as total_products,
      COUNT(*) as total_skus,
      COALESCE(SUM(stock_qty), 0) as total_units,
      ROUND(COALESCE(SUM(stock_qty * price), 0), 2) as inventory_retail_value,
      ROUND(COALESCE(SUM(stock_qty * cost_price), 0), 2) as inventory_cost_value,
      SUM(CASE WHEN stock_qty <= reorder_point THEN 1 ELSE 0 END) as low_stock_count
    FROM variants
  `);

  const salesSummary = db.get<{
    total_orders: number;
    total_units_sold: number;
    total_revenue: number;
    avg_order_value: number;
  }>(`
    SELECT
      COUNT(*) as total_orders,
      COALESCE(SUM(quantity), 0) as total_units_sold,
      ROUND(COALESCE(SUM(total_amount), 0), 2) as total_revenue,
      ROUND(COALESCE(AVG(total_amount), 0), 2) as avg_order_value
    FROM sales_orders
    WHERE status != 'cancelled'
  `);

  const revenueByCategory = db.all<{ category: string; revenue: number; units: number }>(`
    SELECT category, ROUND(SUM(total_amount), 2) as revenue, SUM(quantity) as units
    FROM sales_orders
    WHERE status != 'cancelled'
    GROUP BY category
    ORDER BY revenue DESC
  `);

  const revenueByChannel = db.all<{ channel: string; revenue: number; orders: number }>(`
    SELECT channel, ROUND(SUM(total_amount), 2) as revenue, COUNT(*) as orders
    FROM sales_orders
    WHERE status != 'cancelled'
    GROUP BY channel
    ORDER BY revenue DESC
  `);

  const stockByWarehouse = db.all<{ warehouse: string; skus: number; units: number; value: number }>(`
    SELECT warehouse, COUNT(*) as skus, SUM(stock_qty) as units, ROUND(SUM(stock_qty * price), 2) as value
    FROM variants
    GROUP BY warehouse
    ORDER BY value DESC
  `);

  const salesTrend = db.all<{ date: string; revenue: number; orders: number }>(`
    SELECT substr(order_date, 1, 7) as month, order_date as date, ROUND(SUM(total_amount), 2) as revenue, COUNT(*) as orders
    FROM sales_orders
    WHERE status != 'cancelled'
    GROUP BY order_date
    ORDER BY order_date ASC
    LIMIT 30
  `);

  const topProducts = db.all<{
    sku: string;
    product_title: string;
    category: string;
    units_sold: number;
    revenue: number;
  }>(`
    SELECT sku, product_title, category, SUM(quantity) as units_sold, ROUND(SUM(total_amount), 2) as revenue
    FROM sales_orders
    WHERE status != 'cancelled'
    GROUP BY sku, product_title, category
    ORDER BY revenue DESC
    LIMIT 8
  `);

  const lowStockItems = listInventoryItems({ lowStockOnly: true, limit: 20 }).items;

  return {
    kpis: {
      total_products: invSummary?.total_products || 0,
      total_skus: invSummary?.total_skus || 0,
      total_units: invSummary?.total_units || 0,
      inventory_retail_value: invSummary?.inventory_retail_value || 0,
      inventory_cost_value: invSummary?.inventory_cost_value || 0,
      low_stock_count: invSummary?.low_stock_count || 0,
      total_orders: salesSummary?.total_orders || 0,
      total_units_sold: salesSummary?.total_units_sold || 0,
      total_revenue: salesSummary?.total_revenue || 0,
      avg_order_value: salesSummary?.avg_order_value || 0,
    },
    revenueByCategory,
    revenueByChannel,
    stockByWarehouse,
    salesTrend,
    topProducts,
    lowStockItems,
  };
}
