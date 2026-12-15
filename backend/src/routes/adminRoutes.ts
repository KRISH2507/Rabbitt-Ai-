import { Router } from 'express';
import { z } from 'zod';
import { requireHumanAuth, requireHumanPermission } from '../middleware/auth';
import { logAudit } from '../services/audit';
import {
  adjustVariantStock,
  createProductWithVariant,
  deleteProduct,
  getAnalyticsOverview,
  getProductByIdOrSku,
  listGroupedCatalog,
  listInventoryItems,
  listSalesOrders,
  updateProductOrVariant,
} from '../services/inventoryService';

export const adminRouter = Router();

adminRouter.use(requireHumanAuth);

adminRouter.get('/analytics/overview', requireHumanPermission('analytics:read'), (_req, res) => {
  res.json(getAnalyticsOverview());
});

adminRouter.get('/inventory', requireHumanPermission('inventory:read'), (req, res) => {
  const result = listInventoryItems({
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    category: typeof req.query.category === 'string' ? req.query.category : undefined,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    warehouse: typeof req.query.warehouse === 'string' ? req.query.warehouse : undefined,
    lowStockOnly: req.query.low_stock === 'true',
    limit: req.query.limit ? Number(req.query.limit) : 200,
    offset: req.query.offset ? Number(req.query.offset) : 0,
  });
  res.json(result);
});

adminRouter.get('/products', requireHumanPermission('catalog:read'), (req, res) => {
  const result = listGroupedCatalog({
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    category: typeof req.query.category === 'string' ? req.query.category : undefined,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    limit: req.query.limit ? Number(req.query.limit) : 100,
  });
  res.json(result);
});

adminRouter.get('/products/:idOrSku', requireHumanPermission('catalog:read'), (req, res) => {
  const product = getProductByIdOrSku(String(req.params.idOrSku));
  if (!product) {
    res.status(404).json({ error: 'Product not found' });
    return;
  }
  res.json({ product });
});

const createProductSchema = z.object({
  title: z.string().min(2),
  category: z.string().min(2),
  description: z.string().optional(),
  status: z.enum(['active', 'draft', 'archived']).optional(),
  sku: z.string().min(2),
  variantTitle: z.string().optional(),
  price: z.number().nonnegative(),
  costPrice: z.number().nonnegative().optional(),
  stockQty: z.number().int().nonnegative().optional(),
  reorderPoint: z.number().int().nonnegative().optional(),
  warehouse: z.string().optional(),
});

adminRouter.post('/products', requireHumanPermission('catalog:write'), (req, res) => {
  const parsed = createProductSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid product payload', details: parsed.error.flatten() });
    return;
  }

  try {
    const product = createProductWithVariant(parsed.data);
    logAudit({
      actorType: 'human',
      actorId: req.human!.email,
      actorRole: req.human!.role,
      action: 'catalog:create',
      resource: `/api/products/${parsed.data.sku}`,
      details: { title: parsed.data.title },
      status: 'allowed',
    });
    res.status(201).json({ product });
  } catch (err) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'Could not create product' });
  }
});

const updateProductSchema = z.object({
  title: z.string().min(2).optional(),
  category: z.string().min(2).optional(),
  description: z.string().optional(),
  status: z.enum(['active', 'draft', 'archived']).optional(),
  price: z.number().nonnegative().optional(),
  costPrice: z.number().nonnegative().optional(),
  stockQty: z.number().int().nonnegative().optional(),
  reorderPoint: z.number().int().nonnegative().optional(),
  warehouse: z.string().optional(),
});

adminRouter.patch('/products/:idOrSku', requireHumanPermission('catalog:write'), (req, res) => {
  const parsed = updateProductSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid update payload', details: parsed.error.flatten() });
    return;
  }
  const updated = updateProductOrVariant(String(req.params.idOrSku), parsed.data);
  if (!updated) {
    res.status(404).json({ error: 'Product or SKU not found' });
    return;
  }
  logAudit({
    actorType: 'human',
    actorId: req.human!.email,
    actorRole: req.human!.role,
    action: 'catalog:update',
    resource: `/api/products/${req.params.idOrSku}`,
    details: parsed.data,
    status: 'allowed',
  });
  res.json({ product: updated });
});

adminRouter.delete('/products/:idOrSku', requireHumanPermission('catalog:delete'), (req, res) => {
  const result = deleteProduct(String(req.params.idOrSku));
  if (!result.deleted) {
    res.status(404).json({ error: 'Product not found' });
    return;
  }
  logAudit({
    actorType: 'human',
    actorId: req.human!.email,
    actorRole: req.human!.role,
    action: 'catalog:delete',
    resource: `/api/products/${req.params.idOrSku}`,
    details: { title: result.title },
    status: 'allowed',
  });
  res.json(result);
});

const adjustStockSchema = z.object({
  delta: z.number().int().optional(),
  absoluteQty: z.number().int().nonnegative().optional(),
  reason: z.string().optional(),
});

adminRouter.post('/variants/:idOrSku/adjust', requireHumanPermission('inventory:write'), (req, res) => {
  const parsed = adjustStockSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid stock adjustment payload' });
    return;
  }
  const result = adjustVariantStock({
    skuOrVariantId: String(req.params.idOrSku),
    delta: parsed.data.delta,
    absoluteQty: parsed.data.absoluteQty,
    reason: parsed.data.reason,
  });
  if (!result) {
    res.status(404).json({ error: 'Variant/SKU not found' });
    return;
  }
  logAudit({
    actorType: 'human',
    actorId: req.human!.email,
    actorRole: req.human!.role,
    action: 'inventory:adjust',
    resource: `/api/variants/${result.sku}/adjust`,
    details: result,
    status: 'allowed',
  });
  res.json({ adjustment: result });
});

adminRouter.get('/sales', requireHumanPermission('sales:read'), (req, res) => {
  const orders = listSalesOrders({
    channel: typeof req.query.channel === 'string' ? req.query.channel : undefined,
    category: typeof req.query.category === 'string' ? req.query.category : undefined,
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    limit: req.query.limit ? Number(req.query.limit) : 150,
  });
  res.json({ orders, total: orders.length });
});
