import { config } from '../config';
import { getDb } from '../db/client';
import { HumanPrincipal, Permission } from '../middleware/auth';
import { logAudit } from './audit';
import {
  adjustVariantStock,
  createProductWithVariant,
  deleteProduct,
  getAnalyticsOverview,
  listInventoryItems,
  listSalesOrders,
  updateProductOrVariant,
} from './inventoryService';

export type PromptActionKind =
  | 'crud_create'
  | 'crud_read'
  | 'crud_update'
  | 'crud_delete'
  | 'excel_export'
  | 'excel_upload_trigger'
  | 'dashboard_generate';

export interface ParsedIntent {
  kind: PromptActionKind;
  engine: 'llm' | 'deterministic';
  confidence: number;
  params: Record<string, unknown>;
}

export interface DashboardSpec {
  title: string;
  subtitle: string;
  generatedAt: string;
  kpis: Array<{ label: string; value: string; subtext?: string; tone?: 'default' | 'warn' | 'good' }>;
  charts: Array<{
    id: string;
    title: string;
    type: 'bar' | 'pie' | 'line' | 'area';
    xKey: string;
    yKey: string;
    secondaryKey?: string;
    data: Array<Record<string, unknown>>;
  }>;
  table?: {
    title: string;
    columns: string[];
    rows: Array<Record<string, unknown>>;
  };
}

export interface PromptExecutionResult {
  intent: ParsedIntent;
  requiredPermission: Permission;
  allowed: boolean;
  message: string;
  data?: unknown;
  dashboard?: DashboardSpec;
  downloadAction?: {
    url: string;
    filenameHint: string;
    type: string;
    format: string;
  };
  uploadTrigger?: {
    openUploadModal: boolean;
    templateUrl: string;
  };
}

function extractNumber(text: string, patterns: RegExp[]): number | undefined {
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]) {
      const n = Number(m[1].replace(/,/g, ''));
      if (!Number.isNaN(n)) return n;
    }
  }
  return undefined;
}

function extractCategory(text: string): string | undefined {
  const lower = text.toLowerCase();
  if (lower.includes('formal shirt') || lower.includes('shirts') || lower.includes('shirt')) {
    return 'Formal Shirts';
  }
  if (lower.includes('trouser') || lower.includes('pants')) return 'Trousers';
  if (lower.includes('blazer')) return 'Blazers';
  if (lower.includes('suit')) return 'Suits';
  if (lower.includes('khaki') || lower.includes('chino')) return 'Khakis & Chinos';
  if (lower.includes('footwear') || lower.includes('shoe') || lower.includes('boot') || lower.includes('belt')) {
    return 'Footwear & Accessories';
  }
  return undefined;
}

function extractWarehouse(text: string): string | undefined {
  const lower = text.toLowerCase();
  if (lower.includes('gurugram') || lower.includes('gurgaon') || lower.includes('hq')) {
    return 'Gurugram-HQ';
  }
  if (lower.includes('mumbai')) return 'Mumbai-West';
  if (lower.includes('bengaluru') || lower.includes('bangalore')) return 'Bengaluru-South';
  return undefined;
}

function extractSku(text: string): string | undefined {
  // Match BB-... or numeric 10-14 digit EAN SKUs or `SKU <token>`
  const skuPrefix = text.match(/(?:sku[:\s#-]*)([A-Za-z0-9_-]{4,})/i);
  if (skuPrefix) return skuPrefix[1];
  const bbMatch = text.match(/\b(BB-[A-Za-z0-9_-]+)\b/i);
  if (bbMatch) return bbMatch[1];
  const eanMatch = text.match(/\b(\d{10,14})\b/);
  if (eanMatch) return eanMatch[1];
  return undefined;
}

async function tryLlmIntentParse(prompt: string): Promise<ParsedIntent | null> {
  if (!config.geminiApiKey && !config.openaiApiKey) {
    return null;
  }

  const systemInstruction = `You parse e-commerce inventory admin prompts into strict JSON.
Return ONLY valid JSON with shape:
{
  "kind": "crud_create" | "crud_read" | "crud_update" | "crud_delete" | "excel_export" | "excel_upload_trigger" | "dashboard_generate",
  "params": { ... }
}
Rules:
- crud_create params: title, category, sku, price (number), stockQty (number), warehouse, variantTitle
- crud_read params: search, category, warehouse, lowStockOnly (boolean), target ("inventory" | "sales")
- crud_update params: sku, title, price (number), stockDelta (number), stockQty (number), status ("active"|"draft"|"archived"), reorderPoint (number)
- crud_delete params: identifier (sku or product id or title)
- excel_export params: type ("inventory"|"sales"|"low_stock"|"template"), format ("xlsx"|"csv"), category, warehouse
- excel_upload_trigger params: action ("open_upload")
- dashboard_generate params: title, focus (array of "revenue"|"category"|"channel"|"warehouse"|"low_stock"|"top_skus"|"trend"|"margin")`;

  try {
    if (config.openaiApiKey) {
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.openaiApiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: prompt },
          ],
        }),
      });
      if (resp.ok) {
        const json = (await resp.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = json.choices?.[0]?.message?.content;
        if (content) {
          const parsed = JSON.parse(content) as { kind: PromptActionKind; params: Record<string, unknown> };
          if (parsed.kind) {
            return { kind: parsed.kind, engine: 'llm', confidence: 0.95, params: parsed.params || {} };
          }
        }
      }
    } else if (config.geminiApiKey) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${config.geminiApiKey}`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${systemInstruction}\n\nUser prompt: ${prompt}` }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0 },
        }),
      });
      if (resp.ok) {
        const json = (await resp.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          const parsed = JSON.parse(text) as { kind: PromptActionKind; params: Record<string, unknown> };
          if (parsed.kind) {
            return { kind: parsed.kind, engine: 'llm', confidence: 0.95, params: parsed.params || {} };
          }
        }
      }
    }
  } catch (err) {
    console.warn('LLM prompt parse failed, falling back to deterministic engine:', err);
  }
  return null;
}

export function deterministicIntentParse(prompt: string): ParsedIntent {
  const lower = prompt.toLowerCase().trim();
  const category = extractCategory(prompt);
  const warehouse = extractWarehouse(prompt);
  const sku = extractSku(prompt);

  // 1. Excel Upload trigger
  if (
    /\b(upload|import)\b/.test(lower) &&
    /\b(excel|xlsx|csv|sheet|spreadsheet|inventory|file|bulk)\b/.test(lower)
  ) {
    return {
      kind: 'excel_upload_trigger',
      engine: 'deterministic',
      confidence: 0.92,
      params: { action: 'open_upload' },
    };
  }

  // 2. Excel Export / Download trigger
  if (/\b(export|download|generate\s+template|excel\s+template)\b/.test(lower)) {
    const format = lower.includes('csv') ? 'csv' : 'xlsx';
    let type: 'inventory' | 'sales' | 'low_stock' | 'template' = 'inventory';
    if (lower.includes('template')) type = 'template';
    else if (lower.includes('sales') || lower.includes('orders')) type = 'sales';
    else if (lower.includes('low stock') || lower.includes('low-stock') || lower.includes('reorder')) {
      type = 'low_stock';
    }
    return {
      kind: 'excel_export',
      engine: 'deterministic',
      confidence: 0.94,
      params: { type, format, category, warehouse },
    };
  }

  // 3. Dashboard generation
  if (
    /\b(dashboard|chart|graph|visuali[sz]e|analytics|insights|report|breakdown|pulse|overview)\b/.test(
      lower
    ) &&
    !/\b(delete|remove|add|create|update|set|increase|decrease)\b/.test(lower)
  ) {
    const focus: string[] = [];
    if (lower.includes('category') || lower.includes('categories')) focus.push('category');
    if (lower.includes('channel')) focus.push('channel');
    if (lower.includes('warehouse') || lower.includes('hub')) focus.push('warehouse');
    if (lower.includes('low stock') || lower.includes('reorder') || lower.includes('alert')) {
      focus.push('low_stock');
    }
    if (lower.includes('top') || lower.includes('best')) focus.push('top_skus');
    if (lower.includes('trend') || lower.includes('daily') || lower.includes('time')) {
      focus.push('trend');
    }
    if (lower.includes('margin') || lower.includes('profit')) focus.push('margin');
    if (focus.length === 0) {
      focus.push('category', 'channel', 'low_stock', 'top_skus');
    }
    return {
      kind: 'dashboard_generate',
      engine: 'deterministic',
      confidence: 0.91,
      params: {
        title: prompt.length > 65 ? `${prompt.slice(0, 62)}...` : prompt,
        focus,
        category,
        warehouse,
      },
    };
  }

  // 4. Delete
  if (/^\s*(delete|remove|purge)\b/.test(lower) || /\b(delete|remove)\s+(product|sku|item)\b/.test(lower)) {
    const idMatch = prompt.match(/(?:product|sku|id|#)\s*[:#-]?\s*([A-Za-z0-9_-]+)/i);
    const identifier = sku || idMatch?.[1] || prompt.replace(/^(delete|remove|purge)\s+/i, '').trim();
    return {
      kind: 'crud_delete',
      engine: 'deterministic',
      confidence: 0.9,
      params: { identifier },
    };
  }

  // 5. Create product
  if (/^\s*(add|create|new|insert)\b/.test(lower) && !/\b(stock|units|qty|quantity)\b/.test(lower.slice(0, 25))) {
    const quotedTitle = prompt.match(/["']([^"']+)["']/)?.[1];
    const namedTitle =
      quotedTitle ||
      prompt
        .replace(/^(add|create|new|insert)\s+(a\s+|new\s+)?(product\s+)?/i, '')
        .split(/\b(in\s+category|category|sku|at\s+price|price|with\s+stock|stock|qty|warehouse)\b/i)[0]
        .trim();

    const price =
      extractNumber(prompt, [
        /(?:price|rs\.?|inr|₹)\s*[:=]?\s*(\d+(?:\.\d+)?)/i,
        /(\d+(?:\.\d+)?)\s*(?:inr|rs)/i,
      ]) ?? 2999;

    const stockQty =
      extractNumber(prompt, [
        /(?:stock|qty|quantity|units)\s*[:=]?\s*(\d+)/i,
        /with\s+(\d+)\s+units/i,
      ]) ?? 30;

    const generatedSku =
      sku ||
      `BB-${(namedTitle || 'ITEM')
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '')
        .slice(0, 6)}-${Date.now().toString().slice(-4)}`;

    return {
      kind: 'crud_create',
      engine: 'deterministic',
      confidence: 0.89,
      params: {
        title: namedTitle || 'Blackberrys New Menswear Item',
        category: category || 'Formal Shirts',
        sku: generatedSku,
        price,
        stockQty,
        warehouse: warehouse || 'Gurugram-HQ',
      },
    };
  }

  // 6. Update product / adjust stock
  if (
    /\b(update|set|change|adjust|increase|decrease|add|restock|reduce|archive|activate)\b/.test(lower) &&
    (sku || /\b(price|stock|qty|units|status|reorder)\b/.test(lower))
  ) {
    const addMatch = prompt.match(/(?:increase|add|restock)\s+(?:stock\s+)?(?:by\s+)?(\d+)/i);
    const decMatch = prompt.match(/(?:decrease|reduce|deduct)\s+(?:stock\s+)?(?:by\s+)?(\d+)/i);
    const setStockMatch = prompt.match(/(?:set|update)\s+stock(?:\s+to)?\s*[:=]?\s*(\d+)/i);
    const priceMatch = extractNumber(prompt, [
      /(?:price\s*(?:to|=|:)?\s*(?:rs\.?|inr|₹)?\s*)(\d+(?:\.\d+)?)/i,
      /(?:rs\.?|inr|₹)\s*(\d+(?:\.\d+)?)/i,
    ]);
    const reorderMatch = extractNumber(prompt, [/reorder(?:\s*point)?\s*(?:to|=|:)?\s*(\d+)/i]);

    let status: 'active' | 'draft' | 'archived' | undefined;
    if (lower.includes('archive')) status = 'archived';
    else if (lower.includes('draft')) status = 'draft';
    else if (lower.includes('activate')) status = 'active';

    const stockDelta = addMatch
      ? Number(addMatch[1])
      : decMatch
        ? -Number(decMatch[1])
        : undefined;
    const stockQty = setStockMatch ? Number(setStockMatch[1]) : undefined;

    return {
      kind: 'crud_update',
      engine: 'deterministic',
      confidence: 0.88,
      params: {
        sku: sku || '',
        price: priceMatch,
        stockDelta,
        stockQty,
        reorderPoint: reorderMatch,
        status,
      },
    };
  }

  // 7. Default: Read / Query inventory or sales
  const lowStockOnly =
    lower.includes('low stock') ||
    lower.includes('low-stock') ||
    lower.includes('out of stock') ||
    lower.includes('reorder');
  const target = lower.includes('sales') || lower.includes('orders') ? 'sales' : 'inventory';

  let search: string | undefined;
  if (!category && !warehouse && !lowStockOnly) {
    const cleaned = prompt
      .replace(/^(show|list|find|get|search|fetch|display|what\s+are)\s+(all\s+|me\s+)?(the\s+)?/i, '')
      .replace(/\b(products|items|inventory|skus|orders|sales)\b/gi, '')
      .trim();
    if (cleaned.length >= 2 && cleaned.length <= 40) {
      search = cleaned;
    }
  }

  return {
    kind: 'crud_read',
    engine: 'deterministic',
    confidence: 0.85,
    params: {
      target,
      search,
      category,
      warehouse,
      lowStockOnly,
    },
  };
}

function getRequiredPermission(kind: PromptActionKind): Permission {
  switch (kind) {
    case 'crud_create':
      return 'catalog:write';
    case 'crud_update':
      return 'inventory:write';
    case 'crud_delete':
      return 'catalog:delete';
    case 'excel_export':
      return 'excel:export';
    case 'excel_upload_trigger':
      return 'excel:import';
    case 'dashboard_generate':
      return 'prompt:dashboard';
    case 'crud_read':
    default:
      return 'prompt:read';
  }
}

function buildDashboardFromIntent(params: Record<string, unknown>): DashboardSpec {
  const overview = getAnalyticsOverview();
  const focus = Array.isArray(params.focus) ? (params.focus as string[]) : ['category', 'channel', 'low_stock'];
  const categoryFilter = typeof params.category === 'string' ? params.category : undefined;
  const warehouseFilter = typeof params.warehouse === 'string' ? params.warehouse : undefined;

  const charts: DashboardSpec['charts'] = [];

  if (focus.includes('category') || charts.length === 0) {
    charts.push({
      id: 'rev-by-category',
      title: 'Revenue by Product Category (INR)',
      type: 'bar',
      xKey: 'category',
      yKey: 'revenue',
      secondaryKey: 'units',
      data: overview.revenueByCategory,
    });
  }

  if (focus.includes('channel')) {
    charts.push({
      id: 'rev-by-channel',
      title: 'Sales Mix by Channel',
      type: 'pie',
      xKey: 'channel',
      yKey: 'revenue',
      data: overview.revenueByChannel,
    });
  }

  if (focus.includes('warehouse')) {
    charts.push({
      id: 'stock-by-warehouse',
      title: 'Inventory Valuation by Warehouse (INR)',
      type: 'bar',
      xKey: 'warehouse',
      yKey: 'value',
      secondaryKey: 'units',
      data: overview.stockByWarehouse,
    });
  }

  if (focus.includes('trend')) {
    charts.push({
      id: 'sales-trend',
      title: 'Daily Sales Revenue Trend',
      type: 'area',
      xKey: 'date',
      yKey: 'revenue',
      data: overview.salesTrend,
    });
  }

  if (focus.includes('margin') || focus.includes('top_skus')) {
    charts.push({
      id: 'top-skus',
      title: 'Top Revenue SKUs',
      type: 'bar',
      xKey: 'sku',
      yKey: 'revenue',
      secondaryKey: 'units_sold',
      data: overview.topProducts.slice(0, 6),
    });
  }

  // Ensure at least 2 charts for rich dashboard presentation
  if (charts.length === 1) {
    charts.push({
      id: 'stock-by-warehouse',
      title: 'Inventory Valuation by Warehouse (INR)',
      type: 'bar',
      xKey: 'warehouse',
      yKey: 'value',
      data: overview.stockByWarehouse,
    });
  }

  const invFiltered = listInventoryItems({
    category: categoryFilter,
    warehouse: warehouseFilter,
    lowStockOnly: focus.includes('low_stock'),
    limit: 12,
  });

  const grossMarginPct =
    overview.kpis.inventory_retail_value > 0
      ? (
          ((overview.kpis.inventory_retail_value - overview.kpis.inventory_cost_value) /
            overview.kpis.inventory_retail_value) *
          100
        ).toFixed(1)
      : '0.0';

  return {
    title: String(params.title || 'Blackberrys Live Inventory & Sales Dashboard'),
    subtitle: [
      categoryFilter ? `Category: ${categoryFilter}` : 'All Categories',
      warehouseFilter ? `Warehouse: ${warehouseFilter}` : 'All Warehouses',
    ].join(' • '),
    generatedAt: new Date().toISOString(),
    kpis: [
      {
        label: 'Total Revenue',
        value: `₹${overview.kpis.total_revenue.toLocaleString('en-IN')}`,
        subtext: `${overview.kpis.total_orders} fulfilled/active orders`,
        tone: 'good',
      },
      {
        label: 'Inventory Valuation',
        value: `₹${overview.kpis.inventory_retail_value.toLocaleString('en-IN')}`,
        subtext: `${overview.kpis.total_units.toLocaleString('en-IN')} units across ${overview.kpis.total_skus} SKUs`,
      },
      {
        label: 'Avg Gross Margin',
        value: `${grossMarginPct}%`,
        subtext: `AOV ₹${overview.kpis.avg_order_value.toLocaleString('en-IN')}`,
        tone: 'good',
      },
      {
        label: 'Low Stock Alerts',
        value: String(overview.kpis.low_stock_count),
        subtext: 'SKUs at or below reorder point',
        tone: overview.kpis.low_stock_count > 0 ? 'warn' : 'good',
      },
    ],
    charts: charts.slice(0, 3),
    table: {
      title: focus.includes('low_stock') ? 'Low Stock SKUs Requiring Replenishment' : 'Filtered Inventory Snapshot',
      columns: ['sku', 'title', 'category', 'warehouse', 'stock_qty', 'reorder_point', 'price'],
      rows: invFiltered.items.map((i) => ({
        sku: i.sku,
        title: i.title,
        category: i.category,
        warehouse: i.warehouse,
        stock_qty: i.stock_qty,
        reorder_point: i.reorder_point,
        price: i.price,
      })),
    },
  };
}

export async function executePrompt(
  prompt: string,
  human: HumanPrincipal
): Promise<PromptExecutionResult> {
  const llmIntent = await tryLlmIntentParse(prompt);
  const intent = llmIntent || deterministicIntentParse(prompt);
  const requiredPermission = getRequiredPermission(intent.kind);

  // Strict RBAC check on resolved prompt intent
  if (!human.permissions.includes(requiredPermission)) {
    logAudit({
      actorType: 'prompt',
      actorId: human.email,
      actorRole: human.role,
      action: `prompt:${intent.kind}`,
      resource: '/api/prompts/execute',
      details: { prompt, requiredPermission, reason: 'RBAC denied' },
      status: 'denied',
    });
    return {
      intent,
      requiredPermission,
      allowed: false,
      message: `RBAC Denied: Role '${human.role}' cannot execute '${intent.kind}' (requires '${requiredPermission}').`,
    };
  }

  // Execute the allowed intent
  let message = '';
  let data: unknown;
  let dashboard: DashboardSpec | undefined;
  let downloadAction: PromptExecutionResult['downloadAction'];
  let uploadTrigger: PromptExecutionResult['uploadTrigger'];

  switch (intent.kind) {
    case 'crud_create': {
      const p = intent.params;
      const created = createProductWithVariant({
        title: String(p.title || 'Blackberrys New Product'),
        category: String(p.category || 'Formal Shirts'),
        sku: String(p.sku || `BB-${Date.now().toString().slice(-6)}`),
        variantTitle: String(p.variantTitle || 'Default'),
        price: Number(p.price || 2999),
        stockQty: Number(p.stockQty ?? 25),
        warehouse: String(p.warehouse || 'Gurugram-HQ'),
      });
      data = created;
      message = `Created product "${created?.title}" with SKU ${String(p.sku)} at ₹${Number(p.price || 2999)} (${Number(p.stockQty ?? 25)} units in ${String(p.warehouse || 'Gurugram-HQ')}).`;
      break;
    }

    case 'crud_update': {
      const p = intent.params;
      const skuTarget = String(p.sku || '').trim();
      if (!skuTarget) {
        // Try picking first matching item if user didn't pass SKU explicitly
        throw new Error('Please specify a valid SKU or Product ID to update (e.g. "update SKU 8909520551264 stock to 80").');
      }
      if (p.stockDelta !== undefined) {
        const adj = adjustVariantStock({
          skuOrVariantId: skuTarget,
          delta: Number(p.stockDelta),
          reason: `Prompt: ${prompt}`,
        });
        if (!adj) throw new Error(`SKU '${skuTarget}' not found.`);
        data = adj;
        message = `Adjusted stock for SKU ${adj.sku} from ${adj.previous_qty} to ${adj.new_qty} units.`;
      } else {
        const updated = updateProductOrVariant(skuTarget, {
          price: p.price !== undefined ? Number(p.price) : undefined,
          stockQty: p.stockQty !== undefined ? Number(p.stockQty) : undefined,
          reorderPoint: p.reorderPoint !== undefined ? Number(p.reorderPoint) : undefined,
          status: p.status as 'active' | 'draft' | 'archived' | undefined,
        });
        if (!updated) throw new Error(`Product or SKU '${skuTarget}' not found.`);
        data = updated;
        message = `Updated "${updated.title}" (${skuTarget}) successfully.`;
      }
      break;
    }

    case 'crud_delete': {
      const identifier = String(intent.params.identifier || '').trim();
      if (!identifier) {
        throw new Error('Specify a SKU or Product ID to delete.');
      }
      const deleted = deleteProduct(identifier);
      if (!deleted.deleted) {
        throw new Error(`Could not find product or SKU matching '${identifier}'.`);
      }
      data = deleted;
      message = `Deleted product "${deleted.title}" (ID #${deleted.id}) from catalog and inventory.`;
      break;
    }

    case 'excel_export': {
      const type = String(intent.params.type || 'inventory');
      const format = String(intent.params.format || 'xlsx');
      const params = new URLSearchParams({ type, format });
      if (typeof intent.params.category === 'string') params.set('category', intent.params.category);
      if (typeof intent.params.warehouse === 'string') params.set('warehouse', intent.params.warehouse);

      downloadAction = {
        url: `/api/excel/export?${params.toString()}`,
        filenameHint: `blackberrys-${type}.${format}`,
        type,
        format,
      };
      message = `Prepared ${format.toUpperCase()} export for '${type}'. Your download is ready.`;
      break;
    }

    case 'excel_upload_trigger': {
      uploadTrigger = {
        openUploadModal: true,
        templateUrl: '/api/excel/export?type=template&format=xlsx',
      };
      message = 'Opened bulk Excel/CSV inventory upload workflow. Drop your .xlsx or .csv file or download the template.';
      break;
    }

    case 'dashboard_generate': {
      dashboard = buildDashboardFromIntent(intent.params);
      message = `Generated live dashboard "${dashboard.title}" with ${dashboard.kpis.length} KPIs and ${dashboard.charts.length} charts.`;
      break;
    }

    case 'crud_read':
    default: {
      if (intent.params.target === 'sales') {
        const orders = listSalesOrders({
          category: typeof intent.params.category === 'string' ? intent.params.category : undefined,
          search: typeof intent.params.search === 'string' ? intent.params.search : undefined,
          limit: 25,
        });
        data = { target: 'sales', rows: orders, total: orders.length };
        message = `Found ${orders.length} matching sales orders.`;
      } else {
        const inv = listInventoryItems({
          search: typeof intent.params.search === 'string' ? intent.params.search : undefined,
          category: typeof intent.params.category === 'string' ? intent.params.category : undefined,
          warehouse: typeof intent.params.warehouse === 'string' ? intent.params.warehouse : undefined,
          lowStockOnly: Boolean(intent.params.lowStockOnly),
          limit: 30,
        });
        data = { target: 'inventory', rows: inv.items, total: inv.total };
        message = `Found ${inv.total} matching inventory SKUs (showing ${inv.items.length}).`;
      }
      break;
    }
  }

  logAudit({
    actorType: 'prompt',
    actorId: human.email,
    actorRole: human.role,
    action: `prompt:${intent.kind}`,
    resource: '/api/prompts/execute',
    details: { prompt, engine: intent.engine },
    status: 'allowed',
  });

  return {
    intent,
    requiredPermission,
    allowed: true,
    message,
    data,
    dashboard,
    downloadAction,
    uploadTrigger,
  };
}

export function listSavedDashboards() {
  const db = getDb();
  const rows = db.all<Record<string, unknown>>(
    `SELECT * FROM saved_dashboards ORDER BY id DESC`
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    prompt: r.prompt,
    spec: JSON.parse(String(r.spec_json || '{}')),
    created_by: r.created_by,
    created_at: r.created_at,
  }));
}

export function saveDashboard(title: string, prompt: string, spec: DashboardSpec, createdBy: string) {
  const db = getDb();
  const res = db.run(
    `INSERT INTO saved_dashboards (title, prompt, spec_json, created_by) VALUES (?, ?, ?, ?)`,
    title,
    prompt,
    JSON.stringify(spec),
    createdBy
  );
  return {
    id: Number(res.lastInsertRowid),
    title,
    prompt,
    spec,
    created_by: createdBy,
  };
}
